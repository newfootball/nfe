import type { Locale } from "./messages";

export const CANONICAL_ORIGIN = "https://nfe-foot.com";
export const SITE_NAME = "NFE — Next Football Experience";

/** Only the canonical production host may be indexed; previews and local runs stay hidden. */
export function isIndexable(origin: string) {
	return origin === CANONICAL_ORIGIN;
}

type JsonLd = Record<string, unknown>;

export function publicHead(
	origin: string,
	path: string,
	locale: Locale,
	title: string,
	description: string,
	options: { index?: boolean; jsonLd?: JsonLd[] } = {},
) {
	const url = new URL(path, origin).href;
	const index = (options.index ?? true) && isIndexable(origin);
	return {
		meta: [
			{ title: `${title} | NFE` },
			{ name: "description", content: description },
			{
				name: "robots",
				content: index
					? "index, follow, max-image-preview:large, max-snippet:-1"
					: "noindex, nofollow",
			},
			{ property: "og:site_name", content: SITE_NAME },
			{ property: "og:title", content: title },
			{ property: "og:description", content: description },
			{ property: "og:type", content: "website" },
			{ property: "og:url", content: url },
			{ property: "og:locale", content: ogLocale(locale) },
			{
				property: "og:locale:alternate",
				content: ogLocale(locale === "fr" ? "en" : "fr"),
			},
			{
				property: "og:image",
				content: new URL("/icons/512.png", origin).href,
			},
			{ property: "og:image:width", content: "512" },
			{ property: "og:image:height", content: "512" },
			{ property: "og:image:alt", content: SITE_NAME },
			{ name: "twitter:card", content: "summary" },
			{ name: "twitter:title", content: title },
			{ name: "twitter:description", content: description },
			...(options.jsonLd ?? []).map((data) => ({ "script:ld+json": data })),
		],
		links: [{ rel: "canonical", href: url }, ...alternates(origin, path)],
	};
}

function ogLocale(locale: Locale) {
	return locale === "fr" ? "fr_FR" : "en_GB";
}

function alternates(origin: string, path: string) {
	const match = path.match(/^\/(fr|en)(\/.*)?$/);
	if (!match) return [];
	const rest = match[2] ?? "";
	return [
		...(["fr", "en"] as const).map((hreflang) => ({
			rel: "alternate",
			hrefLang: hreflang,
			href: new URL(`/${hreflang}${rest}`, origin).href,
		})),
		{
			rel: "alternate",
			hrefLang: "x-default",
			href: new URL(rest || "/", origin).href,
		},
	];
}

export function siteJsonLd(origin: string, locale: Locale): JsonLd[] {
	const home = new URL(`/${locale}`, origin).href;
	return [
		{
			"@context": "https://schema.org",
			"@type": "Organization",
			"@id": `${origin}/#organization`,
			name: SITE_NAME,
			alternateName: "NFE",
			url: origin,
			logo: new URL("/icons/512.png", origin).href,
			email: "contact@nfe-foot.com",
		},
		{
			"@context": "https://schema.org",
			"@type": "WebSite",
			"@id": `${origin}/#website`,
			name: SITE_NAME,
			url: home,
			inLanguage: locale === "fr" ? "fr-FR" : "en-GB",
			publisher: { "@id": `${origin}/#organization` },
			potentialAction: {
				"@type": "SearchAction",
				target: {
					"@type": "EntryPoint",
					urlTemplate: `${home}/explore?q={search_term_string}`,
				},
				"query-input": "required name=search_term_string",
			},
		},
	];
}

export function breadcrumbJsonLd(
	origin: string,
	items: { name: string; path: string }[],
): JsonLd {
	return {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: items.map((item, i) => ({
			"@type": "ListItem",
			position: i + 1,
			name: item.name,
			item: new URL(item.path, origin).href,
		})),
	};
}

export const siteSeo = {
	fr: {
		home: {
			title: "Le football amateur en vidéo",
			description:
				"Joueurs, coachs, recruteurs et clubs partagent leurs vidéos de football amateur sur NFE : profils, temps forts et mises en relation.",
		},
		explore: {
			title: "Explorer",
			description:
				"Recherche des joueurs, des coachs, des clubs et des vidéos de football sur NFE.",
		},
	},
	en: {
		home: {
			title: "Grassroots football on video",
			description:
				"Players, coaches, scouts and clubs share their grassroots football videos on NFE: profiles, highlights and connections.",
		},
		explore: {
			title: "Explore",
			description: "Search football players, coaches, clubs and videos on NFE.",
		},
	},
} as const;

const PRIVATE_PATHS = [
	"/admin",
	"/*/admin",
	"/oauth/",
	"/internal/",
	"/recovery",
	"/*/recovery",
	"/messages",
	"/*/messages",
	"/notifications",
	"/*/notifications",
	"/profile",
	"/*/profile",
	"/onboarding",
	"/*/onboarding",
	"/publish",
	"/*/publish",
	"/post/new",
	"/*/post/new",
	"/*/post/my",
	"/*/private",
	"/sign-in",
	"/*/sign-in",
	"/sign-up",
	"/change-password",
	"/forgot-password",
	"/reset-password",
	"/verify-email",
	"/splash",
	"/offline",
];

export function robotsTxt(origin: string) {
	if (!isIndexable(origin)) return "User-agent: *\nDisallow: /\n";
	return [
		"User-agent: *",
		"Allow: /",
		...PRIVATE_PATHS.map((path) => `Disallow: ${path}`),
		"",
		`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`,
		"",
	].join("\n");
}
