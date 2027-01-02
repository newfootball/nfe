import { expect, mock, test } from "bun:test";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { articleAlternates, blogPageSearch } = await import(
	"../src/lib/blog-contract"
);
const { isPublicAddress, toWebp, blogImageResponse } = await import(
	"../src/lib/blog-images.server"
);
const { blogEntries, renderSitemap } = await import(
	"../src/lib/sitemap.server"
);
const { publicHead } = await import("../src/lib/seo");
const { glossary, glossaryMentions, glossaryTermIds } = await import(
	"../src/lib/legal"
);
const { glossaryWordings } = await import("../src/lib/legal/glossary-mentions");
const { MAX_BLOCKS_JSON } = await import("../src/lib/pushrank.server");
const { blogTables } = await import(
	"../tools/appwrite-schema/blog-v1-contract.mts"
);

test("image sources must be public addresses", () => {
	expect(["8.8.8.8", "2606:4700::1111"].every(isPublicAddress)).toBe(true);
	expect(
		[
			"127.0.0.1",
			"10.1.2.3",
			"100.64.1.1",
			"169.254.169.254",
			"172.20.0.1",
			"192.168.1.1",
			"::1",
			"fd00::1",
			"fe80::1",
			"::ffff:10.0.0.1",
			"localhost",
		].some(isPublicAddress),
	).toBe(false);
});

test("images are re-encoded and non-images refused", async () => {
	const png = Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
		"base64",
	);
	const image = await toWebp(new Uint8Array(png));
	expect([image.width, image.height]).toEqual([1, 1]);
	expect(Buffer.from(image.webp).subarray(8, 12).toString()).toBe("WEBP");
	expect(toWebp(new TextEncoder().encode("<svg onload=x>"))).rejects.toThrow();
	expect((await blogImageResponse("../secret")).status).toBe(404);
});

test("only translated articles declare alternates", () => {
	expect(articleAlternates({ fr: "a" })).toBeNull();
	expect(articleAlternates({ fr: "a", en: "b" })).toEqual({
		fr: "/fr/blog/a",
		en: "/en/blog/b",
		default: "/fr/blog/a",
	});
	const head = publicHead(
		"https://nfe-foot.com",
		"/fr/blog/a",
		"fr",
		"A",
		"D",
		{ alternates: null, type: "article" },
	);
	expect(head.links).toEqual([
		{ rel: "canonical", href: "https://nfe-foot.com/fr/blog/a" },
	]);
});

test("the sitemap lists the blog only where it has articles", () => {
	expect(blogEntries([])).toEqual([]);
	const lastmod = "2026-12-01T00:00:00.000Z";
	const xml = renderSitemap(
		"https://nfe-foot.com",
		blogEntries([{ path: "/fr/blog/a", lastmod }]),
	);
	expect(xml).toContain("<loc>https://nfe-foot.com/fr/blog</loc>");
	expect(xml).toContain("<loc>https://nfe-foot.com/fr/blog/a</loc>");
	expect(xml).not.toContain("hreflang");
	expect(xml).not.toContain("/en/");
});

test("page numbers come from a strict search parameter", () => {
	expect(blogPageSearch({ page: "2" })).toEqual({ page: 2 });
	for (const page of ["1", "0", "-1", "x", "1.5", "9999", undefined])
		expect(blogPageSearch({ page })).toEqual({});
});

test("glossary mentions follow accents, case and plurals, whole words only", () => {
	expect(
		glossaryMentions("fr", "Les AILIERS et milieux défensifs, numéro 10."),
	).toEqual(["milieu-defensif", "meneur", "ailier"]);
	expect(glossaryMentions("fr", "Un maillot, un essaim, U150")).toEqual([]);
	expect(glossaryMentions("en", "Wingers on a talent day")).toEqual([
		"winger",
		"talent-day",
	]);
});

test("every wording finds its own term only, and every override names a term", () => {
	for (const locale of ["fr", "en"] as const) {
		const ids = glossaryTermIds(locale);
		for (const [id, wordings] of Object.entries(glossaryWordings[locale])) {
			expect(ids).toContain(id);
			for (const wording of wordings)
				expect(glossaryMentions(locale, wording)).toEqual([id]);
		}
		for (const { id, term } of glossary[locale].groups.flatMap(
			(group) => group.entries,
		))
			if (!glossaryWordings[locale][id])
				expect(glossaryMentions(locale, term)).toEqual([id]);
	}
});

test("columns hold what the webhook writes", () => {
	const columns = blogTables.blog_articles?.columns;
	expect(columns?.blocks?.size).toBe(MAX_BLOCKS_JSON);
	for (const locale of ["fr", "en"] as const)
		expect(glossaryTermIds(locale).join("|").length + 2).toBeLessThan(
			columns?.terms?.size ?? 0,
		);
});
