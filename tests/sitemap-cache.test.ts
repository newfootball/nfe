import { afterEach, expect, test } from "bun:test";
import {
	cachedSitemapEntries,
	publicPageEntries,
	renderSitemap,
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

test("public pages list one URL per locale with an un-prefixed x-default", () => {
	const entries = publicPageEntries(new Set(["/players"]));
	const players = entries.find((e) => e.paths.includes("/fr/players"));
	expect(players?.paths).toEqual(["/fr/players", "/en/players"]);
	expect(players?.alternates?.default).toBe("/players");
	const term = entries.find((e) => e.paths.includes("/fr/glossary/gardien"));
	expect(term?.alternates).toEqual({
		fr: "/fr/glossary/gardien",
		en: "/en/glossary/goalkeeper",
		default: "/glossary/gardien",
	});
	expect(
		entries.flatMap((e) => e.paths).every((p) => /^\/(fr|en)\//.test(p)),
	).toBe(true);
	const xml = renderSitemap("https://nfe-foot.com", [players!]);
	expect(xml).toContain(
		'hreflang="x-default" href="https://nfe-foot.com/players"',
	);
});

test("only directory pages with a profile enter the sitemap", () => {
	const paths = publicPageEntries(
		new Set(["/players", "/players/city/paris"]),
	).flatMap((e) => e.paths);
	expect(paths).toContain("/fr/players");
	expect(paths).toContain("/en/players/city/paris");
	expect(paths).not.toContain("/fr/clubs");
	expect(paths).not.toContain("/fr/recruiters");
	expect(paths).not.toContain("/fr/players/goalkeeper");
	expect(paths).not.toContain("/fr/players/city/lyon");
	expect(paths).toContain("/fr/glossary");
});
