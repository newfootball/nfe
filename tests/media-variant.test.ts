import { afterAll, beforeAll, expect, mock, spyOn, test } from "bun:test";
import * as mediaServer from "../src/lib/media.server";
import {
	ImageWidthSchema,
	posterPath,
	sizedImage,
} from "../src/lib/media-contract";
import {
	assetResponse,
	postMediaResponse,
} from "../src/lib/media-routes.server";
import {
	createVariantStore,
	resizeImage,
} from "../src/lib/media-variant.server";

const media = {
	version: "v1",
	mimetype: "image/webp",
	denied: false,
	kind: "thumbnail",
};
let source: Uint8Array<ArrayBuffer>;
let downloads = 0;
let origin: ReturnType<typeof Bun.serve>;

async function sign() {
	if (media.denied) throw new Error("forbidden");
	return { ...media, url: origin.url.href, expiresAt: Date.now() + 60_000 };
}

// A 24-bit BMP is the simplest container to synthesize a detailed picture in.
async function picture(width: number, height: number) {
	const stride = Math.ceil((width * 3) / 4) * 4;
	const bmp = new Uint8Array(54 + stride * height);
	const view = new DataView(bmp.buffer);
	bmp.set([0x42, 0x4d]);
	view.setUint32(2, bmp.length, true);
	view.setUint32(10, 54, true);
	view.setUint32(14, 40, true);
	view.setInt32(18, width, true);
	view.setInt32(22, height, true);
	view.setUint16(26, 1, true);
	view.setUint16(28, 24, true);
	for (let i = 54; i < bmp.length; i++) bmp[i] = (i * 37 + (i >> 5) * 11) % 251;
	return new Uint8Array(await new Bun.Image(bmp).webp({ quality: 90 }).bytes());
}
beforeAll(async () => {
	spyOn(mediaServer, "signedMedia").mockImplementation(sign);
	spyOn(mediaServer, "signedPostMedia").mockImplementation(sign);
	source = await picture(720, 1280);
	origin = Bun.serve({
		port: 0,
		fetch: () => {
			downloads++;
			return new Response(source);
		},
	});
});
afterAll(async () => {
	await origin.stop(true);
	mock.restore();
});
const get = (path: string, headers?: HeadersInit) =>
	new Request(`https://app.example.test${path}`, { headers });

test("only canonical media paths are sized", () => {
	expect(sizedImage("/media/abc", 96)).toBe("/media/abc?w=96");
	expect(posterPath("p1")).toBe("/post-media/p1/thumbnail?w=1080");
	for (const other of [
		"/logo.svg",
		"blob:https://app.example.test/1",
		"/media/abc?w=96",
		"/post-media/p1/video",
		"https://elsewhere.test/media/abc",
	])
		expect(sizedImage(other, 96)).toBe(other);
	expect(ImageWidthSchema.safeParse(97).success).toBe(false);
});

test("a resized picture keeps its ratio and never grows", async () => {
	const small = await resizeImage(source, 360);
	expect(small.byteLength).toBeLessThan(source.byteLength);
	expect(await new Bun.Image(small).metadata()).toMatchObject({
		width: 360,
		height: 640,
		format: "webp",
	});
	const narrow = await picture(64, 64);
	const kept = await resizeImage(narrow, 640);
	expect((await new Bun.Image(kept).metadata()).width).toBe(64);
	const broken = new Uint8Array([1, 2, 3]);
	expect(await resizeImage(broken, 96)).toBe(broken);
});

test("the store shares concurrent work and stays within its byte limit", async () => {
	let loads = 0;
	const small = await resizeImage(source, 96);
	const store = createVariantStore(small.byteLength + 1, async () => {
		loads++;
		return source;
	});
	const a = { url: "", version: "a" },
		b = { url: "", version: "b" };
	await Promise.all([store(a, 96), store(a, 96)]);
	await store(a, 96);
	expect(loads).toBe(1);
	await store(b, 96);
	await store(a, 96);
	expect(loads).toBe(3);
});

test("a failed download is not remembered", async () => {
	let fail = true;
	const store = createVariantStore(1_000_000, async () => {
		if (fail) throw new Error("unavailable");
		return source;
	});
	const a = { url: "", version: "a" };
	await expect(store(a, 96)).rejects.toThrow("unavailable");
	fail = false;
	expect((await store(a, 96)).byteLength).toBeGreaterThan(0);
});

test("sized routes answer from cache only after authorization", async () => {
	downloads = 0;
	const cover = await postMediaResponse(
		"p1",
		"thumbnail",
		get("/post-media/p1/thumbnail?w=360"),
	);
	expect(cover.status).toBe(200);
	expect(cover.headers.get("cache-control")).toBe("private, max-age=600");
	const etag = cover.headers.get("etag") ?? "";
	expect(etag).toBe('"v1-360"');
	const again = await postMediaResponse(
		"p1",
		"thumbnail",
		get("/post-media/p1/thumbnail?w=360", { "If-None-Match": etag }),
	);
	expect(again.status).toBe(304);
	const avatar = await assetResponse("a1", get("/media/a1?w=360"));
	expect(avatar.status).toBe(200);
	expect(avatar.headers.get("vary")).toBe("Cookie");
	expect(downloads).toBe(1);
	media.denied = true;
	const denied = await assetResponse("a1", get("/media/a1?w=360"));
	media.denied = false;
	expect(denied.status).toBe(404);
	expect(denied.headers.get("cache-control")).toBe("private, no-store");
});

test("bare, unknown-width and video requests keep their contract", async () => {
	const bare = await assetResponse("a1", get("/media/a1"));
	expect(bare.status).toBe(307);
	expect(bare.headers.get("cache-control")).toBe("private, no-store");
	for (const width of ["97", "abc", "-1", "1e9"])
		expect(
			(await assetResponse("a1", get(`/media/a1?w=${width}`))).status,
		).toBe(404);
	media.mimetype = "video/mp4";
	const video = await assetResponse("a1", get("/media/a1?w=96"));
	const post = await postMediaResponse(
		"p1",
		"video",
		get("/post-media/p1/video?w=96"),
	);
	media.mimetype = "image/webp";
	expect([video.status, post.status]).toEqual([307, 307]);
});

test("a private message image is never resized nor cached", async () => {
	media.kind = "message";
	const before = downloads;
	const response = await assetResponse("m1", get("/media/m1?w=360"));
	media.kind = "thumbnail";
	expect(response.status).toBe(307);
	expect(response.headers.get("cache-control")).toBe("private, no-store");
	expect(downloads).toBe(before);
});
