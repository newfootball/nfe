import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	FIXTURE_LOCATION,
	generateTimedMetadataVideo,
} from "../scripts/media-fixtures";
import { mp4MetadataBoxes, stripMp4Metadata } from "../src/lib/media-metadata";
import { inspectContent } from "../src/lib/media-policy";
import {
	MediaContentError,
	sanitizeVideo,
	videoRemuxArgs,
} from "../src/lib/media-storage.server";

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
});
