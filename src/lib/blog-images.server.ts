import "@tanstack/react-start/server-only";
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { storage } from "./media-storage.server";
import type { RehostedImage } from "./pushrank.server";

const MAX_IMAGES = 20;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const MAX_WIDTH = 1600;
/** PushRank waits 30 s for an answer: all images share half of it. */
const DEADLINE_MS = 15_000;
const NAME = /^[0-9a-f]{64}\.webp$/;

const internal = new BlockList();
for (const [network, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["224.0.0.0", 3],
] as const)
	internal.addSubnet(network, prefix, "ipv4");

/** IPv6 is accepted only as global unicast (2000::/3). */
export function isPublicAddress(address: string) {
	const family = isIP(address);
	if (family === 4) return !internal.check(address, "ipv4");
	return family === 6 && /^[23][0-9a-f]{3}:/i.test(address);
}

async function assertPublicHost(url: URL) {
	if (url.protocol !== "https:" || url.port || url.username)
		throw new Error("Refused image URL");
	const host = url.hostname.replace(/^\[|\]$/g, "");
	const addresses = isIP(host)
		? [{ address: host }]
		: await lookup(host, { all: true });
	if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address)))
		throw new Error("Refused image host");
}

async function download(source: string, signal: AbortSignal) {
	const url = new URL(source);
	await assertPublicHost(url);
	const response = await fetch(url, { signal, redirect: "error" });
	if (!response.ok || !response.body) throw new Error("Image unavailable");
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of response.body) {
		size += chunk.byteLength;
		if (size > MAX_IMAGE_BYTES) throw new Error("Image too large");
		chunks.push(chunk);
	}
	return new Uint8Array(Buffer.concat(chunks));
}

/** Re-encoding drops metadata and refuses anything that is not an image. */
export async function toWebp(bytes: Uint8Array<ArrayBuffer>) {
	const image = new Bun.Image(bytes, { maxPixels: MAX_PIXELS })
		.resize(MAX_WIDTH, undefined, { withoutEnlargement: true })
		.webp({ quality: 80 });
	const webp = await image.bytes();
	const { width, height } = await new Bun.Image(webp).metadata();
	return { webp, width, height };
}

export async function rehostImages(
	urls: string[],
	report: (error: unknown) => void,
): Promise<Map<string, RehostedImage>> {
	const hosted = new Map<string, RehostedImage>();
	if (!urls.length) return hosted;
	let target: ReturnType<typeof storage>;
	try {
		target = storage();
	} catch (error) {
		report(error);
		return hosted;
	}
	const { config, s3 } = target;
	const signal = AbortSignal.timeout(DEADLINE_MS);
	try {
		await Promise.all(
			urls.slice(0, MAX_IMAGES).map(async (source) => {
				try {
					const { webp, width, height } = await toWebp(
						await download(source, signal),
					);
					const name = `${createHash("sha256").update(webp).digest("hex")}.webp`;
					await s3.send(
						new PutObjectCommand({
							Bucket: config.B2_BUCKET_NAME,
							Key: `${config.START_MEDIA_PREFIX}blog/${name}`,
							Body: webp,
							ContentType: "image/webp",
						}),
						{ abortSignal: signal },
					);
					hosted.set(source, { url: `/blog-image/${name}`, width, height });
				} catch (error) {
					report(error);
				}
			}),
		);
	} finally {
		s3.destroy();
	}
	return hosted;
}

/** Public and immutable: the name is the digest of the bytes. */
export async function blogImageResponse(name: string) {
	const missing = (status: number) =>
		new Response(null, { status, headers: { "Cache-Control": "no-store" } });
	if (!NAME.test(name)) return missing(404);
	let target: ReturnType<typeof storage> | undefined;
	try {
		target = storage();
		const { config, s3 } = target;
		const object = await s3.send(
			new GetObjectCommand({
				Bucket: config.B2_BUCKET_NAME,
				Key: `${config.START_MEDIA_PREFIX}blog/${name}`,
			}),
		);
		const bytes = await object.Body?.transformToByteArray();
		if (!bytes) return missing(404);
		return new Response(new Uint8Array(bytes), {
			headers: {
				"Content-Type": "image/webp",
				"Content-Length": String(bytes.byteLength),
				"Cache-Control": "public, max-age=31536000, immutable",
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch (error) {
		return missing((error as Error).name === "NoSuchKey" ? 404 : 503);
	} finally {
		target?.s3.destroy();
	}
}
