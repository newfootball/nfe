import { expect, test } from "bun:test";
import { cityLabel } from "../src/lib/directory-catalog";
import { localePath, switchLocalePath } from "../src/lib/public-locale";
import {
	isIndexable,
	localeAlternates,
	profilePageJsonLd,
	publicHead,
	robotsTxt,
	siteJsonLd,
	videoJsonLd,
} from "../src/lib/seo";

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

const meta = (head: ReturnType<typeof publicHead>, key: string) =>
	head.meta.find(
		(m) =>
			("property" in m && m.property === key) ||
			("name" in m && m.name === key),
	) as { content: string } | undefined;

test("public directory pages keep their query in every language alternate", () => {
	expect(localeAlternates("/en/players?page=2")).toEqual({
		fr: "/fr/players?page=2",
		en: "/en/players?page=2",
		default: "/players?page=2",
	});
	expect(localeAlternates("/fr")).toEqual({
		fr: "/fr",
		en: "/en",
		default: "/",
	});
	expect(localeAlternates("/players")).toBeNull();
	expect(localeAlternates("/french")).toBeNull();
});

test("explicit alternates win over the path when ids are translated", () => {
	const head = publicHead(origin, "/fr/glossary/gardien", "fr", "T", "D", {
		alternates: {
			fr: "/fr/glossary/gardien",
			en: "/en/glossary/goalkeeper",
			default: "/glossary/gardien",
		},
	});
	expect(head.links).toContainEqual({
		rel: "alternate",
		hrefLang: "en",
		href: `${origin}/en/glossary/goalkeeper`,
	});
	expect(meta(head, "og:locale:alternate")?.content).toBe("en_GB");
	expect(
		meta(publicHead(origin, "/players", "fr", "T", "D"), "og:locale:alternate"),
	).toBeUndefined();
});

test("posts share their thumbnail as a large card typed as a video", () => {
	const head = publicHead(origin, "/fr/post/abc", "fr", "T", "D", {
		type: "video.other",
		image: { url: "/media/abc/preview", alt: "T", large: true },
	});
	expect(meta(head, "og:type")?.content).toBe("video.other");
	expect(meta(head, "og:image")?.content).toBe(`${origin}/media/abc/preview`);
	expect(meta(head, "og:image:width")).toBeUndefined();
	expect(meta(head, "twitter:card")?.content).toBe("summary_large_image");
	expect(meta(head, "twitter:image")?.content).toBe(
		`${origin}/media/abc/preview`,
	);
	const site = publicHead(origin, "/fr", "fr", "T", "D");
	expect(meta(site, "og:type")?.content).toBe("website");
	expect(meta(site, "twitter:card")?.content).toBe("summary");
	expect(meta(site, "og:image:width")?.content).toBe("512");
});

test("posts describe a VideoObject with thumbnail, author and upload date", () => {
	const video = videoJsonLd(
		origin,
		"/en/post/abc",
		"en",
		{
			id: "abc",
			title: "Volley",
			description: "",
			createdAt: "2026-01-01T00:00:00.000Z",
			publishedAt: "2026-01-02T00:00:00.000Z",
			mediaPreview: "/media/abc/preview",
			author: { id: "u1", name: "Lea" },
		},
		"/media/abc/video",
	);
	expect(video).toMatchObject({
		"@type": "VideoObject",
		url: `${origin}/en/post/abc`,
		name: "Volley",
		description: "Volley",
		thumbnailUrl: [`${origin}/media/abc/preview`],
		uploadDate: "2026-01-02T00:00:00.000Z",
		contentUrl: `${origin}/media/abc/video`,
		inLanguage: "en-GB",
		author: { "@type": "Person", name: "Lea", url: `${origin}/en/user/u1` },
	});
});

test("profiles describe a ProfilePage around a Person", () => {
	const page = profilePageJsonLd(origin, "/fr/user/u1", "fr", {
		id: "u1",
		name: "Lea",
		biography: null,
		image: "/media/avatar/u1",
	});
	expect(page).toMatchObject({
		"@type": "ProfilePage",
		url: `${origin}/fr/user/u1`,
		mainEntity: {
			"@type": "Person",
			identifier: "u1",
			name: "Lea",
			image: `${origin}/media/avatar/u1`,
		},
	});
	expect(page.mainEntity).not.toHaveProperty("description");
});

test("empty directories are kept out of the index", () => {
	const head = publicHead(origin, "/fr/coaches", "fr", "T", "D", {
		index: false,
	});
	expect(meta(head, "robots")?.content).toBe("noindex, nofollow");
});

test("locale paths and the language switch keep the current page", () => {
	expect(localePath("fr", "/")).toBe("/fr");
	expect(localePath("en", "/players/city/paris")).toBe(
		"/en/players/city/paris",
	);
	expect(switchLocalePath("/fr/players/goalkeeper", "en")).toBe(
		"/en/players/goalkeeper",
	);
	expect(switchLocalePath("/fr", "en")).toBe("/en");
	expect(switchLocalePath("/", "en")).toBe("/en");
	expect(cityLabel("paris")).toBe("Paris");
});

test("an empty directory page is noindex on the canonical origin", async () => {
	const { directoryHead } = await import("../src/lib/directory-page");
	const page = (users: unknown[]) =>
		({
			origin,
			locale: "fr",
			path: "/clubs",
			title: "Clubs",
			page: 1,
			users,
			hasNext: false,
			unavailable: false,
		}) as unknown as Parameters<typeof directoryHead>[0];
	const robots = (users: unknown[]) =>
		(
			directoryHead(page(users)) as { meta?: Record<string, string>[] }
		).meta?.find((m) => m.name === "robots");
	expect(robots([])).toEqual({ name: "robots", content: "noindex, nofollow" });
	expect(robots([{ id: "u1" }])).toEqual({
		name: "robots",
		content: "index, follow, max-image-preview:large, max-snippet:-1",
	});
});
