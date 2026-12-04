import "@tanstack/react-start/server-only";
import { createReadStream } from "node:fs";
import { chmod, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	ListObjectVersionsCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import type { Models } from "node-appwrite";
import { z } from "zod";
import { AuthFailure } from "./auth-context.server";
import {
	MediaMetadataError,
	mp4MetadataBoxes,
	webpMetadataChunks,
} from "./media-metadata";
import { inspectContent } from "./media-policy";

const ConfigSchema = z.object({
	B2_APPLICATION_KEY_ID: z.string().min(1),
	B2_APPLICATION_KEY: z.string().min(1),
	B2_BUCKET_NAME: z.string().min(1),
	B2_REGION: z.string().min(1),
	B2_ENDPOINT: z
		.url()
		.refine((v) => /^https:\/\/s3\.[a-z0-9-]+\.backblazeb2\.com\/?$/.test(v)),
	START_MEDIA_PREFIX: z.string().regex(/^[a-zA-Z0-9/_-]{1,200}\/$/),
	START_MEDIA_MAX_VIDEO_BYTES: z.coerce
		.number()
		.int()
		.min(1)
		.max(512 * 1024 ** 2)
		.default(100 * 1024 ** 2),
	START_MEDIA_MAX_IMAGE_BYTES: z.coerce
		.number()
		.int()
		.min(1)
		.max(10 * 1024 ** 2)
		.default(2 * 1024 ** 2),
	START_MEDIA_READ_TTL_SECONDS: z.coerce
		.number()
		.int()
		.min(2)
		.max(120)
		.default(120),
	START_MEDIA_MAX_DURATION: z.coerce
		.number()
		.int()
		.min(1)
		.max(600)
		.default(180),
	START_MEDIA_PROCESS_TIMEOUT_MS: z.coerce
		.number()
		.int()
		.min(1000)
		.max(120000)
		.default(60000),
	START_MEDIA_DAILY_UPLOADS: z.coerce
		.number()
		.int()
		.min(1)
		.max(1000)
		.default(40),
	START_MEDIA_DAILY_BYTES: z.coerce
		.number()
		.int()
		.min(1)
		.max(50 * 1024 ** 3)
		.default(2 * 1024 ** 3),
	START_MEDIA_VALIDATION_CONCURRENCY: z.coerce
		.number()
		.int()
		.min(1)
		.max(16)
		.default(2),
});
export function storageConfig() {
	const c = ConfigSchema.parse(process.env);
	if (new URL(c.B2_ENDPOINT).hostname !== `s3.${c.B2_REGION}.backblazeb2.com`)
		throw new Error("Invalid endpoint");
	return c;
}
export function objectRef(a: Models.DefaultRow) {
	const config = storageConfig();
	if (
		a.provider !== "B2" ||
		a.bucket !== config.B2_BUCKET_NAME ||
		!a.objectKey.startsWith(config.START_MEDIA_PREFIX) ||
		!a.objectKey.endsWith(`/${a.$id}`)
	)
		throw new AuthFailure("forbidden");
	return { Bucket: String(a.bucket), Key: String(a.objectKey) };
}
export function storage() {
	const c = storageConfig();
	return {
		config: c,
		s3: new S3Client({
			endpoint: c.B2_ENDPOINT,
			region: c.B2_REGION,
			forcePathStyle: true,
			maxAttempts: 2,
			requestHandler: { requestTimeout: 20000, connectionTimeout: 5000 },
			credentials: {
				accessKeyId: c.B2_APPLICATION_KEY_ID,
				secretAccessKey: c.B2_APPLICATION_KEY,
			},
			requestChecksumCalculation: "WHEN_REQUIRED",
			responseChecksumValidation: "WHEN_REQUIRED",
		}),
	};
}
type StoredAsset = {
	bucket: string;
	objectKey: string;
	versionId: string;
	byteSize: number;
	sha256: string;
	kind: string;
	mimetype: string;
};
export class MediaContentError extends Error {}
const FREE = new TextEncoder().encode("free");
async function run(args: string[], timeout: number) {
	const p = Bun.spawn(args, {
		stdout: "pipe",
		stderr: "ignore",
		env: { PATH: process.env.PATH },
		timeout,
	});
	const output = await new Response(p.stdout).text();
	if ((await p.exited) || output.length > 32768)
		throw new MediaContentError("Content processing failed");
	return output;
}
const handleReader =
	(handle: Awaited<ReturnType<typeof open>>) =>
	async (offset: number, length: number) => {
		const buffer = new Uint8Array(length);
		const { bytesRead } = await handle.read(buffer, 0, length, offset);
		return buffer.subarray(0, bytesRead);
	};
async function assertNoMetadata(path: string, kind: string, size: number) {
	try {
		if (kind !== "video") {
			if (webpMetadataChunks(await Bun.file(path).bytes()).length)
				throw new MediaContentError("Metadata present");
			return;
		}
		const handle = await open(path, "r");
		try {
			const boxes = await mp4MetadataBoxes(handleReader(handle), size);
			if (boxes.length) throw new MediaContentError("Metadata present");
		} finally {
			await handle.close();
		}
	} catch (e) {
		if (e instanceof MediaMetadataError)
			throw new MediaContentError("Unsupported content");
		throw e;
	}
}
const ffmpegInput = (kind: string, path: string) => [
	"-max_alloc",
	"67108864",
	"-nostdin",
	"-v",
	"error",
	"-xerror",
	"-threads",
	"1",
	"-protocol_whitelist",
	"file",
	"-f",
	kind === "video" ? "mov" : "webp_pipe",
	"-i",
	path,
];
// Stream copy of the first video and first audio track only: data, subtitle and timed-metadata
// (`mebx`) tracks, chapters, and container/stream tags never reach storage. No re-encoding.
export function videoRemuxArgs(input: string, output: string) {
	return [
		"ffmpeg",
		...ffmpegInput("video", input),
		"-map",
		"0:v:0",
		"-map",
		"0:a:0?",
		"-c",
		"copy",
		"-map_metadata",
		"-1",
		"-map_metadata:s",
		"-1",
		"-map_chapters",
		"-1",
		"-bitexact",
		"-fflags",
		"+bitexact",
		"-movflags",
		"+faststart",
		"-f",
		"mp4",
		output,
	];
}
// Remuxes `input` to `output`, then turns the muxer's `udta`/`meta` stubs into zero-filled
// `free` boxes in place, so offsets and samples stay untouched.
export async function sanitizeVideo(
	input: string,
	output: string,
	timeout: number,
) {
	try {
		await run(videoRemuxArgs(input, output), timeout);
		const size = Bun.file(output).size,
			handle = await open(output, "r+");
		try {
			const boxes = await mp4MetadataBoxes(handleReader(handle), size);
			for (const box of boxes) {
				await handle.write(FREE, 0, 4, box.offset + 4);
				const zeros = new Uint8Array(Math.min(box.size - box.header, 65536));
				for (let at = box.header; at < box.size; at += zeros.byteLength)
					await handle.write(
						zeros,
						0,
						Math.min(zeros.byteLength, box.size - at),
						box.offset + at,
					);
			}
		} finally {
			await handle.close();
		}
		return size;
	} catch (e) {
		await rm(output, { force: true });
		if (e instanceof MediaMetadataError)
			throw new MediaContentError("Unsupported content");
		throw e;
	}
}
function probeSummary(probe: string) {
	try {
		const p = JSON.parse(probe) as {
			streams?: Record<string, unknown>[];
			format?: { format_name?: unknown; duration?: unknown };
		};
		return {
			streams: (p.streams ?? []).map((s) =>
				[s.codec_type, s.codec_name, s.pix_fmt, s.width, s.height]
					.filter((x) => x !== undefined)
					.join(":"),
			),
			format: p.format?.format_name,
			duration: p.format?.duration,
		};
	} catch {
		return null;
	}
}
async function inspect(path: string, kind: string, timeout: number) {
	const config = storageConfig();
	const probe = await run(
		[
			"ffprobe",
			"-max_alloc",
			"67108864",
			"-f",
			kind === "video" ? "mov" : "webp_pipe",
			"-v",
			"error",
			"-protocol_whitelist",
			"file",
			"-show_entries",
			"stream=codec_type,codec_name,pix_fmt,width,height:format=format_name,duration",
			"-of",
			"json",
			path,
		],
		timeout,
	);
	let metadata: ReturnType<typeof inspectContent>;
	try {
		metadata = inspectContent(
			kind,
			JSON.parse(probe),
			config.START_MEDIA_MAX_DURATION,
		);
	} catch (e) {
		console.error(
			JSON.stringify({
				event: "media_rejected",
				kind,
				reason: e instanceof Error ? e.message : "unknown",
				probe: probeSummary(probe),
			}),
		);
		throw new MediaContentError("Unsupported content");
	}
	// Decode all bounded input; probe metadata alone does not establish valid content.
	await run(
		[
			"ffmpeg",
			...ffmpegInput(kind, path),
			"-map",
			"0:v:0",
			"-map",
			"0:a?",
			"-f",
			"null",
			"-",
		],
		timeout,
	);
	return metadata;
}
export async function sha256File(path: string) {
	const hash = new Bun.CryptoHasher("sha256");
	for await (const chunk of Bun.file(path).stream()) hash.update(chunk);
	return hash.digest("hex");
}
export async function validateVersion(asset: StoredAsset) {
	const { s3, config } = storage();
	const timeout = config.START_MEDIA_PROCESS_TIMEOUT_MS;
	let dir: string | undefined;
	try {
		if (
			asset.bucket !== config.B2_BUCKET_NAME ||
			!asset.objectKey.startsWith(config.START_MEDIA_PREFIX) ||
			!asset.versionId
		)
			throw new Error("Foreign asset");
		dir = await mkdtemp(join(tmpdir(), "nfe-media-"));
		await chmod(dir, 0o700);
		const path = join(dir, "input"),
			file = await open(path, "wx", 0o600);
		const hash = new Bun.CryptoHasher("sha256");
		let size = 0;
		try {
			const object = await s3.send(
				new GetObjectCommand({
					Bucket: asset.bucket,
					Key: asset.objectKey,
					VersionId: asset.versionId,
				}),
				{ abortSignal: AbortSignal.timeout(timeout) },
			);
			if (
				object.ContentLength !== asset.byteSize ||
				object.ContentType !== asset.mimetype ||
				object.VersionId !== asset.versionId ||
				!object.Body
			)
				throw new MediaContentError("Object metadata mismatch");
			const reader = object.Body.transformToWebStream().getReader();
			while (true) {
				const { value: bytes, done } = await reader.read();
				if (done) break;
				size += bytes.byteLength;
				if (size > asset.byteSize)
					throw new MediaContentError("Object too large");
				hash.update(bytes);
				await file.writeFile(bytes);
			}
		} finally {
			await file.close();
		}
		if (size !== asset.byteSize || hash.digest("hex") !== asset.sha256)
			throw new MediaContentError("Object hash mismatch");
		// Location/EXIF data is never published: clients strip it, the server refuses it.
		await assertNoMetadata(path, asset.kind, asset.byteSize);
		if (asset.kind !== "video")
			return {
				metadata: await inspect(path, asset.kind, timeout),
				versionId: asset.versionId,
				byteSize: asset.byteSize,
				sha256: asset.sha256,
			};
		// Videos are served from a sanitized remux, validated in full before it is stored.
		const output = join(dir, "output"),
			outputSize = await sanitizeVideo(path, output, timeout);
		if (outputSize < 1 || outputSize > config.START_MEDIA_MAX_VIDEO_BYTES)
			throw new MediaContentError("Unsupported content");
		await assertNoMetadata(output, asset.kind, outputSize);
		const metadata = await inspect(output, asset.kind, timeout);
		const sha256 = await sha256File(output);
		const stored = await s3.send(
			new PutObjectCommand({
				Bucket: asset.bucket,
				Key: asset.objectKey,
				Body: createReadStream(output),
				ContentLength: outputSize,
				ContentType: asset.mimetype,
				CacheControl: "private, no-store",
			}),
			{ abortSignal: AbortSignal.timeout(timeout) },
		);
		if (!stored.VersionId) throw new Error("Unversioned media object");
		return {
			metadata,
			versionId: stored.VersionId,
			byteSize: outputSize,
			sha256,
		};
	} finally {
		if (dir) await rm(dir, { recursive: true, force: true });
		s3.destroy();
	}
}
// Removes every other version of a finalized key (the unsanitized upload, abandoned remuxes).
export async function discardSupersededVersions(
	ref: { Bucket: string; Key: string },
	keep: string,
) {
	const { s3 } = storage();
	try {
		const versions = await s3.send(
			new ListObjectVersionsCommand({
				Bucket: ref.Bucket,
				Prefix: ref.Key,
				MaxKeys: 100,
			}),
		);
		if (versions.IsTruncated) return;
		for (const v of versions.Versions ?? [])
			if (v.Key === ref.Key && v.VersionId && v.VersionId !== keep)
				await s3.send(
					new DeleteObjectCommand({ ...ref, VersionId: v.VersionId }),
				);
	} finally {
		s3.destroy();
	}
}
