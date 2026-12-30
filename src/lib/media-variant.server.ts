import "@tanstack/react-start/server-only";
import type { ImageWidth } from "./media-contract";

type Source = { url: string; version: string };

const cacheBytes = 32 * 1024 * 1024;
const maxPixels = 40_000_000;

// Bytes only, keyed by immutable object version: callers must authorize every
// request before reading a variant, so a hit never grants access by itself.
export function createVariantStore(
	limit: number,
	load: (source: Source) => Promise<Uint8Array<ArrayBuffer>>,
) {
	const cache = new Map<string, Uint8Array<ArrayBuffer>>();
	const pending = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
	let used = 0;
	function remember(key: string, bytes: Uint8Array<ArrayBuffer>) {
		if (bytes.byteLength > limit) return;
		cache.set(key, bytes);
		used += bytes.byteLength;
		for (const [oldest, value] of cache) {
			if (used <= limit) break;
			cache.delete(oldest);
			used -= value.byteLength;
		}
	}
	return async (source: Source, width: ImageWidth) => {
		const key = `${source.version}:${width}`;
		const hit = cache.get(key);
		if (hit) {
			cache.delete(key);
			cache.set(key, hit);
			return hit;
		}
		const running = pending.get(key);
		if (running) return running;
		const task = load(source)
			.then((original) => resizeImage(original, width))
			.then((bytes) => {
				remember(key, bytes);
				return bytes;
			})
			.finally(() => pending.delete(key));
		pending.set(key, task);
		return task;
	};
}

export async function resizeImage(
	original: Uint8Array<ArrayBuffer>,
	width: ImageWidth,
): Promise<Uint8Array<ArrayBuffer>> {
	// The Vite dev server may run on Node, which has no native codec.
	if (typeof Bun === "undefined" || !Bun.Image) return original;
	try {
		const resized = await new Bun.Image(original, { maxPixels })
			.resize(width, undefined, { withoutEnlargement: true })
			.webp({ quality: 72 })
			.bytes();
		return resized.byteLength < original.byteLength
			? new Uint8Array(resized)
			: original;
	} catch {
		return original;
	}
}

export const imageVariant = createVariantStore(cacheBytes, async (source) => {
	const upstream = await fetch(source.url, {
		signal: AbortSignal.timeout(15_000),
	});
	if (!upstream.ok) throw new Error("unavailable");
	return new Uint8Array(await upstream.arrayBuffer());
});
