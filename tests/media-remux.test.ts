import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import {
	FIXTURE_LOCATION,
	generateTimedMetadataVideo,
} from "../scripts/media-fixtures";
import {
	isHevcVideo,
	mp4MetadataBoxes,
	stripMp4Metadata,
} from "../src/lib/media-metadata";
import {
	inspectContent,
	readyPatch,
	uploadIdentity,
} from "../src/lib/media-policy";
import {
	MediaContentError,
	sanitizeVideo,
	sha256File,
	validateVersion,
	videoRemuxArgs,
} from "../src/lib/media-storage.server";
import { isVideoFile } from "../src/lib/media-upload";

const ffmpeg = !!Bun.which("ffmpeg") && !!Bun.which("ffprobe");
const TIMEOUT = 60000;

async function capture(args: string[]) {
	const p = Bun.spawn(args, { stdout: "pipe", stderr: "ignore" });
	const out = await new Response(p.stdout).text();
	expect(await p.exited).toBe(0);
	return out;
}
const probe = async (path: string) =>
	JSON.parse(
		await capture([
			"ffprobe",
			"-v",
			"error",
			"-show_entries",
			"stream=codec_type,codec_name,codec_tag_string,pix_fmt,width,height:stream_tags:format=format_name,duration:format_tags",
			"-of",
			"json",
			path,
		]),
	) as {
		streams: {
			codec_type: string;
			codec_name: string;
			codec_tag_string: string;
			tags?: Record<string, string>;
		}[];
		format: { tags?: Record<string, string> };
	};
const packets = (path: string, stream: string) =>
	capture([
		"ffmpeg",
		"-v",
		"error",
		"-i",
		path,
		"-map",
		stream,
		"-c",
		"copy",
		"-f",
		"streamhash",
		"-",
	]);
const fileReader = (path: string) => async (offset: number, length: number) =>
	new Uint8Array(
		await Bun.file(path)
			.slice(offset, offset + length)
			.arrayBuffer(),
	);

test("remux keeps the first video and audio tracks, copies samples and drops tags", () => {
	const args = videoRemuxArgs("/in", "/out");
	expect(args.slice(args.indexOf("-map"), args.indexOf("-c"))).toEqual([
		"-map",
		"0:v:0",
		"-map",
		"0:a:0?",
	]);
	expect(args.join(" ")).toContain("-c copy");
	expect(args.join(" ")).toContain("-map_metadata -1 -map_metadata:s -1");
	expect(args.join(" ")).toContain("-map_chapters -1");
	expect(args.at(-1)).toBe("/out");
});

test("accepts 4K video in portrait as well as landscape, but not beyond", () => {
	const probe = (width: number, height: number) => ({
		streams: [
			{
				codec_type: "video",
				codec_name: "h264",
				pix_fmt: "yuv420p",
				width,
				height,
			},
		],
		format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "9.2" },
	});
	expect(inspectContent("video", probe(3840, 2160), 180)).toMatchObject({
		width: 3840,
		height: 2160,
	});
	expect(inspectContent("video", probe(2160, 3840), 180)).toMatchObject({
		width: 2160,
		height: 3840,
	});
	expect(() => inspectContent("video", probe(2400, 3840), 180)).toThrow();
	expect(() => inspectContent("video", probe(2160, 4096), 180)).toThrow();
});

test("READY row describes the stored object while the upload identity stays readable", () => {
	const upload = { byteSize: 10, sha256: "a".repeat(64) };
	const stored = {
		byteSize: 8,
		sha256: "b".repeat(64),
		versionId: "v2",
		metadata: { codec: "h264" },
	};
	const ready = readyPatch(upload, stored);
	expect(ready).toMatchObject({
		state: "READY",
		versionId: "v2",
		byteSize: 8,
		sha256: "b".repeat(64),
		leaseUntil: null,
	});
	expect(uploadIdentity(ready)).toEqual(upload);
	expect(JSON.parse(ready.metadataJson).codec).toBe("h264");
	const same = readyPatch(upload, { ...stored, ...upload });
	expect(JSON.parse(same.metadataJson)).toEqual({ codec: "h264" });
	expect(uploadIdentity(same)).toEqual(upload);
	expect(uploadIdentity({ ...upload, metadataJson: "{bad" })).toEqual(upload);
});

describe.skipIf(!ffmpeg)("stored video sanitization", () => {
	let dir: string, input: string, output: string;
	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "nfe-remux-test-"));
		input = join(dir, "phone.mp4");
		output = join(dir, "stored.mp4");
		await generateTimedMetadataVideo(input, {
			size: "320x240",
			seconds: 2,
			bitrate: "300k",
		});
		// The browser upload path zero-fills container metadata boxes before upload.
		const raw = Bun.file(input);
		await Bun.write(
			input,
			await stripMp4Metadata(
				new File([await raw.arrayBuffer()], "phone.mp4", { type: "video/mp4" }),
			),
		);
	});
	afterAll(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("fixture carries a mebx timed-metadata track with the location", async () => {
		const p = await probe(input);
		expect(p.streams.map((s) => s.codec_type)).toEqual([
			"video",
			"audio",
			"data",
		]);
		expect(p.streams[2]?.codec_tag_string).toBe("mebx");
		expect(await Bun.file(input).text()).toContain(FIXTURE_LOCATION);
		expect(() => inspectContent("video", p, 180)).toThrow();
	});

	test("stored output has no mebx track, no container metadata and the same samples", async () => {
		const size = await sanitizeVideo(input, output, TIMEOUT);
		expect(size).toBe(Bun.file(output).size);
		const p = await probe(output);
		expect(p.streams.map((s) => `${s.codec_type}:${s.codec_name}`)).toEqual([
			"video:h264",
			"audio:aac",
		]);
		expect(p.streams.some((s) => s.codec_tag_string === "mebx")).toBe(false);
		expect(Object.keys(p.format.tags ?? {}).sort()).toEqual([
			"compatible_brands",
			"major_brand",
			"minor_version",
		]);
		for (const s of p.streams)
			expect(Object.keys(s.tags ?? {}).sort()).toEqual([
				"handler_name",
				"language",
			]);
		const bytes = await Bun.file(output).text();
		for (const leaked of [FIXTURE_LOCATION, "mebx", "Apple", "Lavf"])
			expect(bytes).not.toContain(leaked);
		expect(await mp4MetadataBoxes(fileReader(output), size)).toEqual([]);
		expect(inspectContent("video", p, 180)).toMatchObject({
			codec: "h264",
			audio: true,
			width: 320,
			height: 240,
		});
		expect(await packets(output, "0:v:0")).toBe(await packets(input, "0:v:0"));
		expect(await packets(output, "0:a:0")).toBe(await packets(input, "0:a:0"));
	});

	test("rejects input ffmpeg cannot remux", async () => {
		const bad = join(dir, "bad.mp4");
		await Bun.write(bad, "not a video");
		await expect(
			sanitizeVideo(bad, join(dir, "bad-out.mp4"), TIMEOUT),
		).rejects.toBeInstanceOf(MediaContentError);
		expect(await Bun.file(join(dir, "bad-out.mp4")).exists()).toBe(false);
	});

	test("validateVersion returns the size and hash of the stored remux", async () => {
		const env = {
			B2_APPLICATION_KEY_ID: "id",
			B2_APPLICATION_KEY: "key",
			B2_BUCKET_NAME: "bucket",
			B2_REGION: "eu-central-003",
			B2_ENDPOINT: "https://s3.eu-central-003.backblazeb2.com",
			START_MEDIA_PREFIX: "media/",
		};
		const saved = Object.fromEntries(
			Object.keys(env).map((k) => [k, process.env[k]]),
		);
		Object.assign(process.env, env);
		const upload = {
			byteSize: Bun.file(input).size,
			sha256: await sha256File(input),
		};
		let stored: Uint8Array | undefined;
		const send = spyOn(S3Client.prototype, "send").mockImplementation((async (
			command: unknown,
		) => {
			if (command instanceof GetObjectCommand)
				return {
					ContentLength: upload.byteSize,
					ContentType: "video/mp4",
					VersionId: "v1",
					Body: { transformToWebStream: () => Bun.file(input).stream() },
				};
			if (command instanceof PutObjectCommand) {
				stored = new Uint8Array(
					await new Response(
						command.input.Body as ReadableStream,
					).arrayBuffer(),
				);
				expect(command.input.ContentLength).toBe(stored.byteLength);
				return { VersionId: "v2" };
			}
			throw new Error("unexpected command");
		}) as never);
		try {
			const validated = await validateVersion({
				kind: "video",
				mimetype: "video/mp4",
				bucket: "bucket",
				objectKey: "media/owner/asset",
				versionId: "v1",
				...upload,
			});
			expect(stored).toBeDefined();
			const bytes = stored as Uint8Array;
			expect(validated.versionId).toBe("v2");
			expect(validated.byteSize).toBe(bytes.byteLength);
			expect(validated.sha256).toBe(
				new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
			);
			expect(validated.sha256).not.toBe(upload.sha256);
			const ready = readyPatch(upload, validated);
			expect([ready.byteSize, ready.sha256]).toEqual([
				bytes.byteLength,
				validated.sha256,
			]);
			expect(uploadIdentity(ready)).toEqual(upload);
		} finally {
			send.mockRestore();
			for (const [k, v] of Object.entries(saved))
				if (v === undefined) delete process.env[k];
				else process.env[k] = v;
		}
	});
});

const hevc =
	ffmpeg &&
	(await capture(["ffmpeg", "-hide_banner", "-encoders"])).includes("libx265");
async function quicktime(path: string, codec: string[]) {
	await capture([
		"ffmpeg",
		"-v",
		"error",
		"-f",
		"lavfi",
		"-i",
		"testsrc=size=320x240:rate=30:duration=1",
		"-f",
		"lavfi",
		"-i",
		"sine=duration=1",
		"-shortest",
		...codec,
		"-pix_fmt",
		"yuv420p",
		"-c:a",
		"aac",
		"-f",
		"mov",
		path,
	]);
	const raw = Bun.file(path);
	return await stripMp4Metadata(
		new File([await raw.arrayBuffer()], "IMG_0001.MOV", {
			type: "video/quicktime",
		}),
	);
}

describe.skipIf(!ffmpeg)("iPhone QuickTime uploads", () => {
	let dir: string;
	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "nfe-mov-test-"));
	});
	afterAll(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("an H.264 .mov is accepted by the browser and stored as a valid MP4", async () => {
		const input = join(dir, "h264.mov"),
			output = join(dir, "h264.mp4");
		const file = await quicktime(input, ["-c:v", "libx264"]);
		expect(isVideoFile(file)).toBe(true);
		expect(await isHevcVideo(file)).toBe(false);
		await Bun.write(input, file);
		const size = await sanitizeVideo(input, output, TIMEOUT);
		const p = await probe(output);
		expect(await mp4MetadataBoxes(fileReader(output), size)).toEqual([]);
		expect(inspectContent("video", p, 180)).toMatchObject({
			codec: "h264",
			audio: true,
			width: 320,
			height: 240,
		});
	});

	test.skipIf(!hevc)("an HEVC .mov is detected before upload", async () => {
		const file = await quicktime(join(dir, "hevc.mov"), [
			"-c:v",
			"libx265",
			"-x265-params",
			"log-level=none",
			"-tag:v",
			"hvc1",
		]);
		expect(isVideoFile(file)).toBe(true);
		expect(await isHevcVideo(file)).toBe(true);
	});
});
