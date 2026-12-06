// Explicit operational command. Dry-run by default; no timer or scheduler.
// Re-encodes attached post covers that are blank (repaired from their video) or larger than
// MAX_EDGE. The previous B2 version is kept and journaled, so a cover can be rolled back.
import { createReadStream } from "node:fs";
import { chmod, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	PutObjectCommand,
} from "@aws-sdk/client-s3";
import { type Models, Query } from "node-appwrite";
import { AssetIdSchema } from "../src/lib/media-contract";
import {
	assetTable,
	databaseId,
	mediaDB,
	patch,
	row,
	transaction,
} from "../src/lib/media-db.server";
import { readyPatch, uploadIdentity } from "../src/lib/media-policy";
import {
	objectRef,
	sha256File,
	storage,
	validateVersion,
} from "../src/lib/media-storage.server";
import { FRAME_FRACTIONS } from "../src/lib/media-thumbnails";

export const MAX_EDGE = 1280;
const SHRINK_ABOVE = 1600;

export function isBlankRgba(data: Uint8Array) {
	let brightest = 0;
	for (let i = 0; i + 3 < data.length; i += 4) {
		if ((data[i + 3] ?? 0) < 250) return true;
		brightest = Math.max(
			brightest,
			data[i] ?? 0,
			data[i + 1] ?? 0,
			data[i + 2] ?? 0,
		);
	}
	return brightest < 12;
}

export function coverAction(cover: {
	width: number;
	height: number;
	blank: boolean;
}) {
	if (cover.blank) return "repair";
	if (Math.max(cover.width, cover.height) > SHRINK_ABOVE) return "shrink";
	return "keep";
}

async function exec(args: string[], timeout: number) {
	const p = Bun.spawn(args, {
		stdout: "pipe",
		stderr: "ignore",
		env: { PATH: process.env.PATH },
		timeout,
	});
	const output = new Uint8Array(await new Response(p.stdout).arrayBuffer());
	if (await p.exited) throw new Error(`${args[0]} failed`);
	return output;
}

const fit = `scale=w='min(${MAX_EDGE},iw)':h='min(${MAX_EDGE},ih)':force_original_aspect_ratio=decrease`;

async function frame(
	input: string[],
	png: string,
	timeout: number,
	seek?: number,
) {
	await rm(png, { force: true });
	await exec(
		[
			"ffmpeg",
			"-nostdin",
			"-v",
			"error",
			...(seek === undefined ? [] : ["-ss", String(seek)]),
			...input,
			"-frames:v",
			"1",
			"-vf",
			fit,
			"-f",
			"image2",
			"-c:v",
			"png",
			png,
		],
		timeout,
	);
	const probe = JSON.parse(
		new TextDecoder().decode(
			await exec(
				[
					"ffprobe",
					"-v",
					"error",
					"-show_entries",
					"stream=width,height",
					"-of",
					"json",
					png,
				],
				timeout,
			),
		),
	) as { streams?: { width?: number; height?: number }[] };
	const width = probe.streams?.[0]?.width ?? 0,
		height = probe.streams?.[0]?.height ?? 0;
	if (!width || !height) throw new Error("Invalid frame");
	const data = await exec(
		[
			"ffmpeg",
			"-nostdin",
			"-v",
			"error",
			"-i",
			png,
			"-pix_fmt",
			"rgba",
			"-f",
			"rawvideo",
			"pipe:1",
		],
		timeout,
	);
	if (data.byteLength !== width * height * 4) throw new Error("Invalid frame");
	return { width, height, data };
}

async function download(a: Models.DefaultRow, path: string, timeout: number) {
	const { s3 } = storage();
	try {
		const object = await s3.send(
			new GetObjectCommand({ ...objectRef(a), VersionId: a.versionId }),
			{ abortSignal: AbortSignal.timeout(timeout) },
		);
		if (!object.Body) throw new Error("Empty object");
		await Bun.write(path, await object.Body.transformToByteArray());
		if ((await sha256File(path)) !== a.sha256)
			throw new Error("Object hash mismatch");
	} finally {
		s3.destroy();
	}
}

async function attached(kind: string, postId?: string) {
	const rows: Models.DefaultRow[] = [];
	let cursor: string | undefined;
	for (;;) {
		const page = await mediaDB().listRows({
			databaseId: databaseId(),
			tableId: assetTable,
			queries: [
				Query.equal("kind", kind),
				Query.equal("state", "ATTACHED"),
				...(postId ? [Query.equal("postId", postId)] : []),
				Query.orderAsc("$id"),
				Query.limit(100),
				...(cursor ? [Query.cursorAfter(cursor)] : []),
			],
			total: false,
		});
		rows.push(...page.rows);
		if (page.rows.length < 100) return rows;
		cursor = page.rows.at(-1)?.$id;
	}
}

async function repairedFrame(
	cover: Models.DefaultRow,
	dir: string,
	timeout: number,
) {
	const [video] = await attached("video", String(cover.postId));
	if (!video || video.ownerId !== cover.ownerId) throw new Error("No video");
	const path = join(dir, "video");
	await download(video, path, timeout);
	const duration = Number(JSON.parse(String(video.metadataJson)).duration);
	if (!Number.isFinite(duration) || duration <= 0)
		throw new Error("No duration");
	for (const fraction of FRAME_FRACTIONS) {
		const candidate = await frame(
			["-f", "mov", "-i", path],
			join(dir, "frame.png"),
			timeout,
			duration * fraction,
		);
		if (!isBlankRgba(candidate.data)) return candidate;
	}
	throw new Error("Every video frame is blank");
}

async function replace(
	cover: Models.DefaultRow,
	pixels: { width: number; height: number; data: Uint8Array },
	dir: string,
	timeout: number,
	maxBytes: number,
) {
	const { default: encode } = await import("@jsquash/webp/encode");
	const bytes = new Uint8Array(
		await encode(
			{
				data: new Uint8ClampedArray(pixels.data),
				width: pixels.width,
				height: pixels.height,
				colorSpace: "srgb",
			} as ImageData,
			{ quality: 85 },
		),
	);
	if (bytes.byteLength < 1 || bytes.byteLength > maxBytes)
		throw new Error("Encoded cover out of bounds");
	const path = join(dir, "cover.webp");
	await Bun.write(path, bytes);
	const sha256 = await sha256File(path),
		ref = objectRef(cover);
	const { s3 } = storage();
	let versionId: string | undefined;
	try {
		const stored = await s3.send(
			new PutObjectCommand({
				...ref,
				Body: createReadStream(path),
				ContentLength: bytes.byteLength,
				ContentType: String(cover.mimetype),
				CacheControl: "private, no-store",
			}),
			{ abortSignal: AbortSignal.timeout(timeout) },
		);
		versionId = stored.VersionId;
		if (!versionId) throw new Error("Unversioned media object");
		const validated = await validateVersion({
			bucket: ref.Bucket,
			objectKey: ref.Key,
			versionId,
			byteSize: bytes.byteLength,
			sha256,
			kind: String(cover.kind),
			mimetype: String(cover.mimetype),
		});
		return validated;
	} catch (e) {
		if (versionId)
			await s3.send(new DeleteObjectCommand({ ...ref, VersionId: versionId }));
		throw e;
	} finally {
		s3.destroy();
	}
}

type Run = {
	execute: boolean;
	timeout: number;
	maxBytes: number;
	journal: Awaited<ReturnType<typeof open>> | null;
};

async function commit(
	cover: Models.DefaultRow,
	next: {
		versionId: string;
		byteSize: number;
		sha256: string;
		metadataJson: string;
	},
) {
	await transaction(async (db, tx) => {
		const live = await row(db, assetTable, cover.$id, tx);
		if (live.state !== "ATTACHED" || live.versionId !== cover.versionId)
			throw new Error("Cover changed concurrently");
		await patch(db, cover.$id, next, tx);
		await db.updateRow({
			databaseId: databaseId(),
			tableId: "media",
			rowId: cover.$id,
			transactionId: tx,
			data: {
				versionId: next.versionId,
				byteSize: next.byteSize,
				checksum: next.sha256,
				metadataJson: next.metadataJson,
				updatedAt: new Date().toISOString(),
			},
		});
	});
}

async function processCover(cover: Models.DefaultRow, dir: string, run: Run) {
	if (cover.mimetype !== "image/webp")
		return { assetId: cover.$id, action: "skip", mimetype: cover.mimetype };
	const path = join(dir, "current.webp");
	await download(cover, path, run.timeout);
	const current = await frame(
		["-f", "webp_pipe", "-i", path],
		join(dir, "current.png"),
		run.timeout,
	);
	const before = (JSON.parse(String(cover.metadataJson)) ?? {}) as {
		width?: number;
		height?: number;
	};
	const action = coverAction({
		width: before.width ?? current.width,
		height: before.height ?? current.height,
		blank: isBlankRgba(current.data),
	});
	const report = {
		assetId: cover.$id,
		postId: cover.postId,
		action,
		width: before.width,
		height: before.height,
		byteSize: cover.byteSize,
	};
	if (action === "keep" || !run.execute)
		return { ...report, dryRun: !run.execute };
	const pixels =
		action === "repair"
			? await repairedFrame(cover, dir, run.timeout)
			: current;
	const stored = await replace(cover, pixels, dir, run.timeout, run.maxBytes);
	const { versionId, byteSize, sha256, metadataJson } = readyPatch(
		uploadIdentity(cover),
		stored,
	);
	await run.journal?.writeFile(
		`${JSON.stringify({
			assetId: cover.$id,
			postId: cover.postId,
			action,
			previous: {
				versionId: cover.versionId,
				byteSize: cover.byteSize,
				sha256: cover.sha256,
				metadataJson: cover.metadataJson,
			},
			next: { versionId, byteSize, sha256 },
		})}\n`,
	);
	await run.journal?.sync();
	try {
		await commit(cover, { versionId, byteSize, sha256, metadataJson });
	} catch (e) {
		const { s3 } = storage();
		try {
			await s3.send(
				new DeleteObjectCommand({ ...objectRef(cover), VersionId: versionId }),
			);
		} finally {
			s3.destroy();
		}
		throw e;
	}
	return { ...report, done: true, newByteSize: byteSize };
}

async function visit(cover: Models.DefaultRow, run: Run) {
	const dir = await mkdtemp(join(tmpdir(), "nfe-cover-"));
	await chmod(dir, 0o700);
	try {
		console.log(JSON.stringify(await processCover(cover, dir, run)));
		return true;
	} catch (e) {
		console.error(
			JSON.stringify({
				assetId: cover.$id,
				error: e instanceof Error ? e.message : "unknown",
			}),
		);
		return false;
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

async function main() {
	const { values } = parseArgs({
		args: Bun.argv.slice(2),
		options: {
			asset: { type: "string", multiple: true },
			execute: { type: "boolean", default: false },
			journal: { type: "string" },
		},
		strict: true,
	});
	if (values.execute && !values.journal)
		throw new Error("Execution requires a new private --journal file");
	const only = new Set((values.asset ?? []).map((v) => AssetIdSchema.parse(v)));
	const { config } = storage();
	const run: Run = {
		execute: values.execute,
		timeout: config.START_MEDIA_PROCESS_TIMEOUT_MS,
		maxBytes: config.START_MEDIA_MAX_IMAGE_BYTES,
		journal: values.journal ? await open(values.journal, "wx", 0o600) : null,
	};
	let failed = 0;
	try {
		for (const cover of await attached("thumbnail")) {
			if (only.size && !only.has(cover.$id)) continue;
			if (!(await visit(cover, run))) failed++;
		}
	} finally {
		await run.journal?.close();
		if (values.journal) await chmod(values.journal, 0o600);
	}
	if (failed) process.exitCode = 1;
}

if (import.meta.main) await main();
