import { expect, test } from "bun:test";
import { isIndexable, publicHead, robotsTxt, siteJsonLd } from "../src/lib/seo";

const origin = "https://nfe-foot.com";

test("localized pages declare canonical, hreflang alternates and x-default", () => {
	const head = publicHead(origin, "/fr/post/abc", "fr", "T", "D");
	expect(head.links).toEqual([
		{ rel: "canonical", href: `${origin}/fr/post/abc` },
		{ rel: "alternate", hrefLang: "fr", href: `${origin}/fr/post/abc` },
		{ rel: "alternate", hrefLang: "en", href: `${origin}/en/post/abc` },
		{ rel: "alternate", hrefLang: "x-default", href: `${origin}/post/abc` },
	]);
	const home = publicHead(origin, "/en", "en", "T", "D");
	expect(home.links.at(-1)).toEqual({
		rel: "alternate",
		hrefLang: "x-default",
		href: `${origin}/`,
	});
});

test("unprefixed pages keep only their canonical and an existing og:image", () => {
	const head = publicHead(origin, "/players", "fr", "T", "D");
	expect(head.links).toEqual([{ rel: "canonical", href: `${origin}/players` }]);
	expect(head.meta).toContainEqual({
		property: "og:image",
		content: `${origin}/icons/512.png`,
	});
});

test("only the canonical origin is indexable", () => {
	const robots = (o: string, index?: boolean) =>
		publicHead(o, "/terms", "fr", "T", "D", { index }).meta.find(
			(m): m is { name: string; content: string } =>
				"name" in m && m.name === "robots",
		);
	expect(robots(origin)).toEqual({
		name: "robots",
		content: "index, follow, max-image-preview:large, max-snippet:-1",
	});
	expect(robots(origin, false)?.content).toBe("noindex, nofollow");
	expect(robots("http://localhost:3000")?.content).toBe("noindex, nofollow");
	expect(isIndexable("https://preview.nfe-foot.com")).toBe(false);
});

test("robots.txt opens the canonical host and closes every other one", () => {
	expect(robotsTxt("http://localhost:3000")).toBe(
		"User-agent: *\nDisallow: /\n",
	);
	const prod = robotsTxt(origin);
	expect(prod).toContain("Allow: /\n");
	expect(prod).toContain("Disallow: /*/admin\n");
	expect(prod).toContain(`Sitemap: ${origin}/sitemap.xml`);
});

test("JSON-LD entries are emitted as head scripts", () => {
	const head = publicHead(origin, "/fr", "fr", "T", "D", {
		jsonLd: siteJsonLd(origin, "fr"),
	});
	const scripts = head.meta.filter((m) => "script:ld+json" in m);
	expect(scripts).toHaveLength(2);
});
