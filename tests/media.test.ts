import { describe, expect, test } from "bun:test";
import {
	AllocateAssetSchema,
	AssetRequestSchema,
	canonicalImage,
	mediaPath,
	PostMediaRequestSchema,
	PublishPostSchema,
} from "../src/lib/media-contract";
import {
	isHevcVideo,
	MediaMetadataError,
	mp4MetadataBoxes,
	stripMp4Metadata,
	stripWebpMetadata,
	webpMetadataChunks,
} from "../src/lib/media-metadata";
import {
	acceptsOperationResult,
	expectedPartBytes,
	inspectContent,
	inspectParts,
	isOwnerOnlyBucketAcl,
	ValidationSlots,
	withinDailyQuota,
} from "../src/lib/media-policy";
import { isVideoFile, VIDEO_ACCEPT } from "../src/lib/media-upload";
import {
	androidMp4,
	iphoneMp4,
	PHONE_LOCATION,
	PHONE_SAMPLES,
	phoneWebp,
	WEBP_IMAGE,
} from "./phone-media-fixtures";

test("private bucket proof fails closed on public, group, foreign and ambiguous ACLs", () => {
	const owner = { Owner: { ID: "fixture-owner" } };
	const grant = {
		Permission: "FULL_CONTROL",
		Grantee: { Type: "CanonicalUser", ID: "fixture-owner" },
	};
	expect(isOwnerOnlyBucketAcl({ ...owner, Grants: [grant] })).toBe(true);
	for (const acl of [
		null,
		{},
		{ ...owner, Grants: [] },
		{ ...owner, Grants: [grant, grant] },
		{ ...owner, Grants: [{ ...grant, Permission: "READ" }] },
		{
			...owner,
			Grants: [
				{
					...grant,
					Grantee: {
						Type: "Group",
						URI: "http://acs.amazonaws.com/groups/global/AllUsers",
					},
				},
			],
		},
		{
			...owner,
			Grants: [{ ...grant, Grantee: { Type: "CanonicalUser", ID: "foreign" } }],
		},
	])
		expect(isOwnerOnlyBucketAcl(acl)).toBe(false);
});

test("operation generations survive expired worker, recovery and replacement interleavings", () => {
	const current = {
		state: "FINALIZING",
		leaseUntil: "2026-10-29T18:00:00.000Z",
		metadataJson: JSON.stringify({ operationToken: "worker-A" }),
	};
	const before = Date.parse("2026-10-29T17:59:00.000Z"),
		after = Date.parse("2026-10-29T18:01:00.000Z");
	expect(
		acceptsOperationResult(current, "FINALIZING", "worker-A", before),
	).toBe(true);
	expect(acceptsOperationResult(current, "FINALIZING", "worker-A", after)).toBe(
		false,
	);
	const replacement = {
		...current,
		leaseUntil: "2026-10-29T18:11:00.000Z",
		metadataJson: JSON.stringify({ operationToken: "worker-B" }),
	};
	expect(
		acceptsOperationResult(replacement, "FINALIZING", "worker-A", after),
	).toBe(false);
	expect(
		acceptsOperationResult(replacement, "FINALIZING", "worker-B", after),
	).toBe(true);
	expect(
		acceptsOperationResult(
			{ ...replacement, state: "CANCELLED", metadataJson: null },
			"FINALIZING",
			"worker-B",
			after,
		),
	).toBe(false);
});

const id = "12345678-1234-4234-8234-123456789abc";
const legacyId = "cllegacy1234567890abcdef";
describe("untrusted media inputs", () => {
	test("accepts opaque persisted IDs without accepting paths or command IDs", () => {
		for (const assetId of [id, legacyId]) {
			expect(AssetRequestSchema.safeParse({ assetId }).success).toBe(true);
			expect(mediaPath(assetId)).toBe(`/media/${assetId}`);
			expect(canonicalImage(`/media/${assetId}`)).toBe(`/media/${assetId}`);
			expect(
				PublishPostSchema.safeParse({
					requestId: id,
					videoId: assetId,
					thumbnailId: assetId,
					title: "test",
					description: "",
				}).success,
			).toBe(true);
		}
		for (const assetId of [
			"../foreign",
			"a/b",
			"a%2Fb",
			"a?b",
			"a#b",
			"https://evil.test/a",
			"a".repeat(37),
		]) {
			expect(AssetRequestSchema.safeParse({ assetId }).success).toBe(false);
			expect(() => mediaPath(assetId)).toThrow();
			expect(canonicalImage(`/media/${assetId}`)).toBeNull();
		}
		expect(
			AllocateAssetSchema.safeParse({
				requestId: legacyId,
				kind: "video",
				byteSize: 12,
				sha256: "a".repeat(64),
				mimetype: "video/mp4",
			}).success,
		).toBe(false);
		expect(
			PublishPostSchema.safeParse({
				requestId: legacyId,
				videoId: id,
				thumbnailId: id,
				title: "test",
				description: "",
			}).success,
		).toBe(false);
	});
	test("preserves delivered legacy post IDs containing internal dots", () => {
		expect(
			PostMediaRequestSchema.safeParse({
				postId: "legacy.post-1",
				kind: "video",
			}).success,
		).toBe(true);
		for (const postId of [".leading", "../foreign", "a/b", "a?b"])
			expect(
				PostMediaRequestSchema.safeParse({ postId, kind: "video" }).success,
			).toBe(false);
	});
	test("rejects injected storage, owner, status and upload identifiers", () => {
		const valid = {
			requestId: id,
			kind: "video",
			byteSize: 12,
			sha256: "a".repeat(64),
			mimetype: "video/mp4",
		};
		expect(AllocateAssetSchema.safeParse(valid).success).toBe(true);
		for (const key of [
			"bucket",
			"key",
			"url",
			"ownerId",
			"uploadId",
			"status",
			"versionId",
		])
			expect(
				AllocateAssetSchema.safeParse({ ...valid, [key]: "foreign" }).success,
			).toBe(false);
		expect(
			AssetRequestSchema.safeParse({ assetId: "../foreign" }).success,
		).toBe(false);
		expect(
			PublishPostSchema.safeParse({
				requestId: id,
				videoId: id,
				thumbnailId: id,
				title: "test",
				description: "",
				status: "PUBLISHED",
			}).success,
		).toBe(false);
	});
	test("allows only canonical image descriptors", () => {
		expect(canonicalImage(`/media/${id}`)).toBe(`/media/${id}`);
		for (const url of [
			"https://evil.test/image.webp",
			"//evil.test/x",
			"/media/../a",
			`/media/${id}?signature=secret`,
			"data:image/svg+xml,x",
		])
			expect(canonicalImage(url)).toBeNull();
	});
});
test("multipart exact sizes, incomplete parts and ETags are server-inspected", () => {
	const size = 5 * 1024 ** 2 + 7;
	expect(expectedPartBytes(size, 2)).toBe(7);
	expect(() => expectedPartBytes(size, 3)).toThrow();
	expect(
		inspectParts(
			size,
			[
				{ PartNumber: 2, Size: 7, ETag: "b" },
				{ PartNumber: 1, Size: 5 * 1024 ** 2, ETag: "a" },
			],
			true,
		).map((p) => p.number),
	).toEqual([1, 2]);
	for (const parts of [
		[{ PartNumber: 1, Size: 7, ETag: "a" }],
		[
			{ PartNumber: 2, Size: 7, ETag: "a" },
			{ PartNumber: 2, Size: 7, ETag: "b" },
		],
		[{ PartNumber: 1, Size: 5 * 1024 ** 2, ETag: "a" }],
	])
		expect(() => inspectParts(size, parts, true)).toThrow();
});
test("content policy rejects unsupported containers, codecs, streams and dimensions", () => {
	const stream = {
		codec_type: "video",
		codec_name: "h264",
		pix_fmt: "yuv420p",
		width: 640,
		height: 360,
	};
	expect(
		inspectContent(
			"video",
			{
				streams: [stream, { codec_type: "audio", codec_name: "aac" }],
				format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "6" },
			},
			180,
		).codec,
	).toBe("h264");
	for (const patch of [
		{ codec_name: "hevc" },
		{ pix_fmt: "yuv444p" },
		{ width: 8000 },
	])
		expect(() =>
			inspectContent(
				"video",
				{
					streams: [{ ...stream, ...patch }],
					format: { format_name: "mp4", duration: "6" },
				},
				180,
			),
		).toThrow();
	expect(() =>
		inspectContent(
			"video",
			{
				streams: [stream],
				format: { format_name: "mp4", duration: "Infinity" },
			},
			180,
		),
	).toThrow();
	expect(() =>
		inspectContent(
			"video",
			{
				streams: [stream, { codec_type: "attachment" }],
				format: { format_name: "mp4", duration: "6" },
			},
			180,
		),
	).toThrow();
	expect(
		inspectContent(
			"avatar",
			{
				streams: [{ ...stream, codec_name: "webp" }],
				format: { format_name: "webp_pipe" },
			},
			180,
		).codec,
	).toBe("webp");
});

describe("upload bounds", () => {
	test("daily quota counts every allocation and its bytes", () => {
		const limits = { uploads: 3, bytes: 100 };
		expect(withinDailyQuota([], 100, limits)).toBe(true);
		expect(withinDailyQuota([], 101, limits)).toBe(false);
		expect(
			withinDailyQuota([{ byteSize: 40 }, { byteSize: 40 }], 20, limits),
		).toBe(true);
		expect(
			withinDailyQuota([{ byteSize: 40 }, { byteSize: 40 }], 21, limits),
		).toBe(false);
		expect(
			withinDailyQuota(
				[{ byteSize: 1 }, { byteSize: 1 }, { byteSize: 1 }],
				1,
				limits,
			),
		).toBe(false);
		for (const byteSize of [-1, "x", null, 1.5])
			expect(withinDailyQuota([{ byteSize }], 1, limits)).toBe(false);
	});
	test("validation slots allow one job per owner within the process bound", () => {
		const slots = new ValidationSlots();
		const a = slots.acquire("a", 2);
		expect(a).not.toBeNull();
		expect(slots.acquire("a", 2)).toBeNull();
		const b = slots.acquire("b", 2);
		expect(b).not.toBeNull();
		expect(slots.acquire("c", 2)).toBeNull();
		a?.();
		a?.();
		expect(slots.active).toBe(1);
		expect(slots.acquire("b", 2)).toBeNull();
		const c = slots.acquire("c", 2);
		expect(c).not.toBeNull();
		b?.();
		c?.();
		expect(slots.active).toBe(0);
	});
});

const ascii = (v: string) => new TextEncoder().encode(v);
function box(type: string, ...children: Uint8Array[]) {
	const size = 8 + children.reduce((n, c) => n + c.byteLength, 0);
	const out = new Uint8Array(size);
	new DataView(out.buffer).setUint32(0, size);
	out.set(ascii(type), 4);
	let at = 8;
	for (const c of children) {
		out.set(c, at);
		at += c.byteLength;
	}
	return out;
}
const location = box("\u00a9xyz", ascii("+48.8566+002.3522/"));
function mp4(...top: Uint8Array[]) {
	return new File(top as BlobPart[], "clip.mp4", { type: "video/mp4" });
}
const readFile = (f: Blob) => async (offset: number, length: number) =>
	new Uint8Array(await f.slice(offset, offset + length).arrayBuffer());
describe("published media carry no location or EXIF metadata", () => {
	const file = mp4(
		box("ftyp", ascii("isom")),
		box("uuid", ascii("xmp-packet")),
		box(
			"moov",
			box("mvhd", new Uint8Array(4)),
			box(
				"trak",
				box("tkhd", new Uint8Array(4)),
				box("mdia", box("minf", box("udta", location))),
			),
			box("meta", ascii("com.apple.quicktime.location.ISO6709")),
			box("udta", location),
		),
		box("mdat", new Uint8Array(32)),
	);
	test("finds metadata at top level and inside the movie and track boxes", async () => {
		expect(
			(await mp4MetadataBoxes(readFile(file), file.size)).map((b) => b.type),
		).toEqual(["uuid", "udta", "meta", "udta"]);
	});
	test("strips in place without moving samples", async () => {
		const stripped = await stripMp4Metadata(file);
		expect(stripped.size).toBe(file.size);
		expect(stripped.type).toBe("video/mp4");
		expect(await mp4MetadataBoxes(readFile(stripped), stripped.size)).toEqual(
			[],
		);
		const before = new Uint8Array(await file.arrayBuffer()),
			after = new Uint8Array(await stripped.arrayBuffer());
		expect(new TextDecoder().decode(after)).not.toContain("+48.8566");
		expect(new TextDecoder().decode(after)).not.toContain("ISO6709");
		expect(after.slice(-40)).toEqual(before.slice(-40));
		expect(after.slice(0, 16)).toEqual(before.slice(0, 16));
		const clean = mp4(box("moov", box("mvhd")), box("mdat"));
		expect(await stripMp4Metadata(clean)).toBe(clean);
	});
	test("fails closed on malformed or oversized box trees", async () => {
		for (const bad of [
			mp4(box("mdat", new Uint8Array(8))),
			mp4(box("moov"), box("moov")),
			mp4(new Uint8Array([0, 0, 0, 64, 0x6d, 0x6f, 0x6f, 0x76])),
			mp4(box("moov", new Uint8Array([0, 0, 0, 4, 0x74, 0x72, 0x61, 0x6b]))),
			mp4(box("moov", new Uint8Array([0, 0, 0, 0, 0x74, 0x72, 0x61, 0x6b]))),
		])
			await expect(
				mp4MetadataBoxes(readFile(bad), bad.size),
			).rejects.toBeInstanceOf(MediaMetadataError);
	});
	test("webp EXIF and XMP chunks are detected, image chunks are not", () => {
		const chunk = (type: string, length: number) => {
			const out = new Uint8Array(8 + length + (length % 2));
			out.set(ascii(type));
			new DataView(out.buffer).setUint32(4, length, true);
			return out;
		};
		const webp = (...chunks: Uint8Array[]) => {
			const body = chunks.reduce((n, c) => n + c.byteLength, 4);
			const out = new Uint8Array(8 + body);
			out.set(ascii("RIFF"));
			new DataView(out.buffer).setUint32(4, body, true);
			out.set(ascii("WEBP"), 8);
			let at = 12;
			for (const c of chunks) {
				out.set(c, at);
				at += c.byteLength;
			}
			return out;
		};
		expect(webpMetadataChunks(webp(chunk("VP8 ", 11)))).toEqual([]);
		expect(
			webpMetadataChunks(
				webp(
					chunk("VP8X", 10),
					chunk("VP8 ", 11),
					chunk("EXIF", 5),
					chunk("XMP ", 3),
				),
			).map((c) => c.type),
		).toEqual(["EXIF", "XMP "]);
		expect(() => webpMetadataChunks(ascii("RIFF0000WAVE"))).toThrow(
			MediaMetadataError,
		);
		const truncated = webp(chunk("VP8 ", 11));
		new DataView(truncated.buffer).setUint32(16, 999, true);
		expect(() => webpMetadataChunks(truncated)).toThrow(MediaMetadataError);
	});
});

const text = async (f: Blob) =>
	new TextDecoder("latin1").decode(await f.arrayBuffer());
describe("phone uploads are stripped and accepted, not refused", () => {
	for (const [name, make] of [
		["iPhone", iphoneMp4],
		["Android", androidMp4],
	] as const)
		test(`${name} MP4 with a location atom`, async () => {
			const file = make();
			expect(await text(file)).toContain(PHONE_LOCATION);
			expect(
				(await mp4MetadataBoxes(readFile(file), file.size)).length,
			).toBeGreaterThan(0);
			const stripped = await stripMp4Metadata(file);
			expect(stripped.size).toBe(file.size);
			expect(await mp4MetadataBoxes(readFile(stripped), stripped.size)).toEqual(
				[],
			);
			const out = await text(stripped);
			expect(out).not.toContain(PHONE_LOCATION);
			expect(out).not.toContain("ISO6709");
			expect(out).toContain(new TextDecoder("latin1").decode(PHONE_SAMPLES));
			expect(out).toContain("trak");
		});
	test("WebP with EXIF GPS and XMP", async () => {
		const file = phoneWebp();
		expect(await text(file)).toContain("GPS 48.8566");
		const stripped = await stripWebpMetadata(file);
		const bytes = new Uint8Array(await stripped.arrayBuffer());
		expect(webpMetadataChunks(bytes)).toEqual([]);
		const view = new DataView(bytes.buffer);
		expect(view.getUint32(4, true)).toBe(bytes.byteLength - 8);
		expect((bytes[20] ?? 0xff) & 0x0c).toBe(0);
		const out = await text(stripped);
		expect(out).not.toContain("48.8566");
		expect(out).toContain(new TextDecoder("latin1").decode(WEBP_IMAGE));
		expect(stripped.type).toBe("image/webp");
		const clean = new File([bytes], "clean.webp", { type: "image/webp" });
		expect(await stripWebpMetadata(clean)).toBe(clean);
	});
	test("unrewritable files are refused before upload", async () => {
		await expect(
			stripMp4Metadata(mp4(box("mdat", new Uint8Array(8)))),
		).rejects.toBeInstanceOf(MediaMetadataError);
		await expect(
			stripWebpMetadata(new File([ascii("RIFF0000WAVE")], "x.webp")),
		).rejects.toBeInstanceOf(MediaMetadataError);
	});
});

describe("iPhone video selection", () => {
	const stsd = (entry: string) =>
		box(
			"trak",
			box(
				"mdia",
				box(
					"minf",
					box(
						"stbl",
						box("stsd", new Uint8Array(8), box(entry, new Uint8Array(78))),
					),
				),
			),
		);
	const movie = (...entries: string[]) =>
		new File(
			[
				box("ftyp", ascii("qt  ")),
				box("mdat", new Uint8Array(8)),
				box("moov", ...entries.map(stsd)),
			] as BlobPart[],
			"IMG_0001.MOV",
			{ type: "video/quicktime" },
		);

	test("MP4 and QuickTime files are accepted, other types are not", () => {
		const file = (name: string, type: string) => new File([], name, { type });
		expect(isVideoFile(file("a.mp4", "video/mp4"))).toBe(true);
		expect(isVideoFile(file("IMG_0001.MOV", "video/quicktime"))).toBe(true);
		expect(isVideoFile(file("IMG_0001.MOV", ""))).toBe(true);
		expect(isVideoFile(file("clip.webm", "video/webm"))).toBe(false);
		expect(isVideoFile(file("clip.mkv", ""))).toBe(false);
		expect(VIDEO_ACCEPT.split(",")).toEqual([
			"video/mp4",
			"video/quicktime",
			".mp4",
			".mov",
		]);
	});

	test("HEVC sample entries are detected, H.264 ones are not", async () => {
		expect(await isHevcVideo(movie("avc1", "mp4a"))).toBe(false);
		for (const entry of ["hvc1", "hev1", "dvh1"])
			expect(await isHevcVideo(movie(entry, "mp4a"))).toBe(true);
		await expect(
			isHevcVideo(mp4(box("ftyp", ascii("isom")))),
		).rejects.toBeInstanceOf(MediaMetadataError);
	});
});
