import "@tanstack/react-start/server-only";
import { Query } from "node-appwrite";
import {
	activeAccounts,
	isAccountActive,
} from "./account-lifecycle-anchor.server";
import { blogSitemapArticles } from "./blog-read.server";
import { nonEmptyDirectoryPaths, readDirectory } from "./directory.server";
import { publicReadConnection } from "./feed.server";
import { glossaryTermIds } from "./legal";
import { sellsOffers } from "./legal/entity";
import { excludeHidden } from "./listing-visibility.server";
import { isIndexable, type LocaleAlternates } from "./seo";

function escapeXml(value: string) {
	return value.replace(
		/[<>&"']/g,
		(char) =>
			({
				"<": "&lt;",
				">": "&gt;",
				"&": "&amp;",
				'"': "&quot;",
				"'": "&apos;",
			})[char] ?? char,
	);
}
type SitemapEntry = {
	paths: string[];
	alternates?: LocaleAlternates;
	lastmod?: unknown;
};
/** One URL per locale, each listing the twin and the un-prefixed x-default. */
function localizedEntry(
	path: string,
	lastmod?: unknown,
	alternates: LocaleAlternates = {
		fr: `/fr${path}`,
		en: `/en${path}`,
		default: path || "/",
	},
): SitemapEntry {
	return { paths: [alternates.fr, alternates.en], alternates, lastmod };
}
function isoDate(value: unknown) {
	if (typeof value !== "string") return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
export function renderSitemap(origin: string, entries: SitemapEntry[]) {
	const href = (path: string) => escapeXml(new URL(path, origin).href);
	const urls = entries.flatMap((entry) => {
		const lastmod = isoDate(entry.lastmod);
		const links = entry.alternates
			? [
					`<xhtml:link rel="alternate" hreflang="fr" href="${href(entry.alternates.fr)}"/>`,
					`<xhtml:link rel="alternate" hreflang="en" href="${href(entry.alternates.en)}"/>`,
					`<xhtml:link rel="alternate" hreflang="x-default" href="${href(entry.alternates.default)}"/>`,
				].join("")
			: "";
		return entry.paths.map(
			(path) =>
				`<url><loc>${href(path)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}${links}</url>`,
		);
	});
	return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join("")}</urlset>`;
}
const SITEMAP_TTL_MS = 10 * 60 * 1000;
let cached: { expiresAt: number; entries: Promise<SitemapEntry[]> } | null =
	null;
export function cachedSitemapEntries(
	load: () => Promise<SitemapEntry[]>,
	now = Date.now(),
) {
	if (cached && cached.expiresAt > now) return cached.entries;
	const entries = load();
	const slot = { expiresAt: now + SITEMAP_TTL_MS, entries };
	cached = slot;
	entries.catch(() => {
		if (cached === slot) cached = null;
	});
	return entries;
}
export function resetSitemapCache() {
	cached = null;
}
/** Directory pages are listed only once they show a profile (see directoryHead). */
export function publicPageEntries(
	directories: ReadonlySet<string>,
): SitemapEntry[] {
	const en = glossaryTermIds("en");
	return [
		...[
			"/about-us",
			"/contact",
			"/legal-notice",
			"/terms",
			...(sellsOffers() ? ["/sales-terms"] : []),
			"/privacy",
			"/cookies",
			"/glossary",
			"/site-map",
			...directories,
		].map((path) => localizedEntry(path)),
		// Glossary ids are translated: pair each French term with its English twin.
		...glossaryTermIds("fr").map((fr, i) =>
			localizedEntry(`/glossary/${fr}`, undefined, {
				fr: `/fr/glossary/${fr}`,
				en: `/en/glossary/${en[i] ?? fr}`,
				default: `/glossary/${fr}`,
			}),
		),
	];
}
/** The blog index is listed in the languages that have an article. */
export function blogEntries(
	articles: Awaited<ReturnType<typeof blogSitemapArticles>>,
): SitemapEntry[] {
	const [fr, en] = ["/fr/blog", "/en/blog"].map((path) =>
		articles.some((article) => article.path.startsWith(`${path}/`))
			? path
			: null,
	);
	const index =
		fr && en
			? [localizedEntry("/blog")]
			: [fr, en].flatMap((path) => (path ? [{ paths: [path] }] : []));
	return [
		...index,
		...articles.map(({ path, lastmod, alternates }) => ({
			paths: [path],
			lastmod,
			alternates,
		})),
	];
}
// One lookup per account across all directory listings: they overlap heavily.
function memoizedActive() {
	const seen = new Map<string, Promise<boolean>>();
	return (userId: string) => {
		let active = seen.get(userId);
		if (!active) {
			active = isAccountActive(userId);
			seen.set(userId, active);
		}
		return active;
	};
}
async function loadSitemapEntries(): Promise<SitemapEntry[]> {
	const c = publicReadConnection();
	const active = memoizedActive();
	const [directories, articles, profiles, posts] = await Promise.all([
		nonEmptyDirectoryPaths((input) => readDirectory(input, active)),
		blogSitemapArticles(),
		c.publicDB.listRows({
			databaseId: c.databaseId,
			tableId: "profiles",
			total: false,
			queries: [
				Query.equal("isOnboarded", true),
				...excludeHidden("$id"),
				Query.orderDesc("updatedAt"),
				Query.orderDesc("$id"),
				Query.select(["$id", "updatedAt"]),
				Query.limit(500),
			],
		}),
		c.publicDB.listRows({
			databaseId: c.databaseId,
			tableId: "posts",
			total: false,
			queries: [
				Query.equal("status", "PUBLISHED"),
				...excludeHidden("userId"),
				Query.orderDesc("updatedAt"),
				Query.orderDesc("$id"),
				Query.select(["$id", "userId", "updatedAt"]),
				Query.limit(1000),
			],
		}),
	]);
	// An orphan or withdrawn author must not enter the public sitemap. Check
	// only authors of this bounded post batch, through keyless permissions.
	const authorIds = [...new Set(posts.rows.map((row) => String(row.userId)))];
	const eligible = new Set<string>();
	for (let offset = 0; offset < authorIds.length; offset += 100) {
		const rows = await c.publicDB.listRows({
			databaseId: c.databaseId,
			tableId: "profiles",
			total: false,
			queries: [
				Query.equal("isOnboarded", true),
				Query.equal("$id", authorIds.slice(offset, offset + 100)),
				Query.select(["$id"]),
				Query.limit(100),
			],
		});
		for (const row of rows.rows) eligible.add(row.$id);
	}
	const ids = [
		...new Set([...profiles.rows.map((row) => row.$id), ...eligible]),
	];
	const activeIds = await activeAccounts(ids);
	return [
		localizedEntry(""),
		localizedEntry("/explore"),
		...publicPageEntries(directories),
		...blogEntries(articles),
		...profiles.rows
			.filter((row) => activeIds.has(row.$id))
			.map((row) =>
				localizedEntry(`/user/${encodeURIComponent(row.$id)}`, row.updatedAt),
			),
		...posts.rows
			.filter(
				(row) =>
					eligible.has(String(row.userId)) && activeIds.has(String(row.userId)),
			)
			.map((row) =>
				localizedEntry(`/post/${encodeURIComponent(row.$id)}`, row.updatedAt),
			),
	];
}
export async function sitemapResponse(request: Request) {
	try {
		const origin = new URL(request.url).origin;
		const entries = await cachedSitemapEntries(loadSitemapEntries);
		const indexable = isIndexable(origin);
		return new Response(renderSitemap(origin, entries), {
			headers: {
				"Content-Type": "application/xml; charset=utf-8",
				...(indexable
					? { "Cache-Control": "public, max-age=3600" }
					: {
							"Cache-Control": "private, no-store",
							"X-Robots-Tag": "noindex, nofollow",
						}),
			},
		});
	} catch {
		return new Response("Sitemap unavailable", {
			status: 503,
			headers: {
				"Cache-Control": "no-store",
				"X-Robots-Tag": "noindex, nofollow",
			},
		});
	}
}
