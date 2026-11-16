import { afterEach, expect, test } from "bun:test";
import {
	cachedSitemapEntries,
	resetSitemapCache,
} from "../src/lib/sitemap.server";

afterEach(resetSitemapCache);

test("reuses entries within the TTL and shares in-flight loads", async () => {
	let loads = 0;
	const load = async () => {
		loads++;
		return [{ paths: ["/fr"] }];
	};
	const first = cachedSitemapEntries(load, 0);
	const second = cachedSitemapEntries(load, 1);
	expect(await first).toBe(await second);
	await cachedSitemapEntries(load, 9 * 60 * 1000);
	expect(loads).toBe(1);
	await cachedSitemapEntries(load, 11 * 60 * 1000);
	expect(loads).toBe(2);
});

test("a failed load is not cached", async () => {
	let loads = 0;
	const failing = async () => {
		loads++;
		throw new Error("down");
	};
	await expect(cachedSitemapEntries(failing, 0)).rejects.toThrow("down");
	await expect(cachedSitemapEntries(failing, 1)).rejects.toThrow("down");
	expect(loads).toBe(2);
});
