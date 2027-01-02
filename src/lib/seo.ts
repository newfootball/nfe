import type { Locale } from "./messages";
import { pageTitle, SITE_TITLE } from "./page-title";

export const CANONICAL_ORIGIN = "https://nfe-foot.com";
const SITE_NAME = SITE_TITLE;

/** Only the canonical production host may be indexed; previews and local runs stay hidden. */
export function isIndexable(origin: string) {
	return origin === CANONICAL_ORIGIN;
}

type JsonLd = Record<string, unknown>;

export type LocaleAlternates = { fr: string; en: string; default: string };

type ShareImage = {
	/** Path on the origin or absolute URL. */
	url: string;
	alt: string;
	width?: number;
	height?: number;
	/** Large previews suit post thumbnails, not square logos or avatars. */
	large?: boolean;
};

const DEFAULT_IMAGE: ShareImage = {
	url: "/icons/512.png",
	alt: SITE_NAME,
	width: 512,
	height: 512,
};

export function publicHead(
	origin: string,
	path: string,
	locale: Locale,
	title: string,
	description: string,
	options: {
		index?: boolean;
		jsonLd?: JsonLd[];
		type?: "website" | "video.other" | "profile" | "article";
		image?: ShareImage;
		/** `null`: the page has no version in the other language. */
		alternates?: LocaleAlternates | null;
	} = {},
) {
	const url = new URL(path, origin).href;
	const index = (options.index ?? true) && isIndexable(origin);
	const image = options.image ?? DEFAULT_IMAGE;
	const alternates =
		options.alternates === undefined
			? localeAlternates(path)
			: options.alternates;
	return {
		meta: [
			{ title: pageTitle(title) },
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
			{ property: "og:type", content: options.type ?? "website" },
			{ property: "og:url", content: url },
			{ property: "og:locale", content: ogLocale(locale) },
			...(alternates
				? [
						{
							property: "og:locale:alternate",
							content: ogLocale(locale === "fr" ? "en" : "fr"),
						},
					]
				: []),
			{ property: "og:image", content: new URL(image.url, origin).href },
			...(image.width && image.height
				? [
						{ property: "og:image:width", content: String(image.width) },
						{ property: "og:image:height", content: String(image.height) },
					]
				: []),
			{ property: "og:image:alt", content: image.alt },
			{
				name: "twitter:card",
				content: image.large ? "summary_large_image" : "summary",
			},
			{ name: "twitter:title", content: title },
			{ name: "twitter:description", content: description },
			{ name: "twitter:image", content: new URL(image.url, origin).href },
			...(options.jsonLd ?? []).map((data) => ({ "script:ld+json": data })),
		],
		links: [
			{ rel: "canonical", href: url },
			...(alternates ? alternateLinks(origin, alternates) : []),
		],
	};
}

function ogLocale(locale: Locale) {
	return locale === "fr" ? "fr_FR" : "en_GB";
}

/** A /fr or /en path has a twin in the other language; x-default is the un-prefixed redirect. */
export function localeAlternates(path: string): LocaleAlternates | null {
	const match = path.match(/^\/(fr|en)([/?].*)?$/);
	if (!match) return null;
	const rest = match[2] ?? "";
	return {
		fr: `/fr${rest}`,
		en: `/en${rest}`,
		default: rest.startsWith("/") ? rest : `/${rest}`,
	};
}

function alternateLinks(origin: string, alternates: LocaleAlternates) {
	return [
		...(["fr", "en"] as const).map((hreflang) => ({
			rel: "alternate",
			hrefLang: hreflang,
			href: new URL(alternates[hreflang], origin).href,
		})),
		{
			rel: "alternate",
			hrefLang: "x-default",
			href: new URL(alternates.default, origin).href,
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

export function videoJsonLd(
	origin: string,
	path: string,
	locale: Locale,
	post: {
		id: string;
		title: string;
		description: string;
		createdAt: string;
		publishedAt: string | null;
		mediaPreview: string;
		author: { id: string; name: string | null };
	},
	video: string,
): JsonLd {
	const url = new URL(path, origin).href;
	return {
		"@context": "https://schema.org",
		"@type": "VideoObject",
		"@id": url,
		url,
		name: post.title,
		description: post.description || post.title,
		thumbnailUrl: [new URL(post.mediaPreview, origin).href],
		uploadDate: post.publishedAt ?? post.createdAt,
		contentUrl: new URL(video, origin).href,
		inLanguage: locale === "fr" ? "fr-FR" : "en-GB",
		author: {
			"@type": "Person",
			name: post.author.name ?? "NFE",
			url: new URL(
				`/${locale}/user/${encodeURIComponent(post.author.id)}`,
				origin,
			).href,
		},
		publisher: { "@id": `${origin}/#organization` },
	};
}

export function profilePageJsonLd(
	origin: string,
	path: string,
	locale: Locale,
	profile: {
		id: string;
		name: string | null;
		biography: string | null;
		image: string | null;
	},
): JsonLd {
	const url = new URL(path, origin).href;
	return {
		"@context": "https://schema.org",
		"@type": "ProfilePage",
		"@id": url,
		url,
		inLanguage: locale === "fr" ? "fr-FR" : "en-GB",
		mainEntity: {
			"@type": "Person",
			"@id": `${url}#person`,
			identifier: profile.id,
			name: profile.name ?? "NFE",
			...(profile.biography ? { description: profile.biography } : {}),
			...(profile.image ? { image: new URL(profile.image, origin).href } : {}),
		},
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
	"/*/sign-up",
	"/change-password",
	"/forgot-password",
	"/reset-password",
	"/verify-email",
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
