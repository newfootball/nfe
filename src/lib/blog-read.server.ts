import "@tanstack/react-start/server-only";
import { type Models, Query } from "node-appwrite";
import { isAppwrite } from "./auth-context.server";
import {
	articleAlternates,
	BLOG_PAGE_SIZE,
	type BlogArticle,
	type BlogImage,
	type BlogPage,
	type BlogSummary,
} from "./blog-contract";
import { publicReadConnection } from "./feed.server";
import type { Locale } from "./messages";
import type { LocaleAlternates } from "./seo";
import { reportUnexpected } from "./server-failure.server";

export const blogTableId = "blog_articles";
const SUMMARY_FIELDS = [
	"$id",
	"slug",
	"title",
	"description",
	"readingMinutes",
	"publishedAt",
	"coverUrl",
	"coverAlt",
	"coverWidth",
	"coverHeight",
];

/** Keyless rows: Appwrite itself withholds hidden articles. */
async function published(queries: string[], total = false) {
	const empty = { rows: [] as Models.DefaultRow[], total: 0 };
	// A shell without a backend (dev, smoke) has no article.
	if (!process.env.START_APPWRITE_ENDPOINT) return empty;
	const c = publicReadConnection();
	try {
		return await c.publicDB.listRows({
			databaseId: c.databaseId,
			tableId: blogTableId,
			total,
			queries: [Query.equal("published", true), ...queries],
		});
	} catch (error) {
		// The blog-v1 schema is not applied yet: the blog is empty, not broken.
		if (isAppwrite(error, 404)) return empty;
		throw error;
	}
}

function cover(row: Models.DefaultRow): BlogImage | null {
	return row.coverUrl
		? {
				url: String(row.coverUrl),
				alt: String(row.coverAlt ?? ""),
				width: Number(row.coverWidth),
				height: Number(row.coverHeight),
			}
		: null;
}
function summaryOf(row: Models.DefaultRow): BlogSummary {
	return {
		slug: String(row.slug),
		title: String(row.title),
		description: String(row.description),
		readingMinutes: Number(row.readingMinutes),
		publishedAt: new Date(row.publishedAt).toISOString(),
		cover: cover(row),
	};
}

export async function blogPage(
	locale: Locale,
	page: number,
): Promise<BlogPage> {
	const result = await published(
		[
			Query.equal("locale", locale),
			Query.orderDesc("publishedAt"),
			Query.orderDesc("$id"),
			Query.select(SUMMARY_FIELDS),
			Query.limit(BLOG_PAGE_SIZE),
			Query.offset((page - 1) * BLOG_PAGE_SIZE),
		],
		true,
	);
	return {
		articles: result.rows.map(summaryOf),
		page,
		pages: Math.max(1, Math.ceil(result.total / BLOG_PAGE_SIZE)),
	};
}

export async function blogArticle(
	locale: Locale,
	slug: string,
): Promise<BlogArticle | null> {
	const { rows } = await published([
		Query.equal("locale", locale),
		Query.equal("slug", slug),
		Query.limit(1),
	]);
	const row = rows[0];
	if (!row) return null;
	const siblings = await published([
		Query.equal("groupKey", String(row.groupKey)),
		Query.orderAsc("publishedAt"),
		Query.select(["$id", "locale", "slug"]),
		Query.limit(10),
	]);
	return {
		...summaryOf(row),
		metaTitle: String(row.metaTitle),
		updatedAt: new Date(row.updatedAt).toISOString(),
		blocks: JSON.parse(String(row.blocks)),
		terms: termIds(row.terms),
		versions: { ...versionsOf(siblings.rows), [locale]: slug },
	};
}

function versionsOf(rows: Models.DefaultRow[]) {
	const versions: Partial<Record<Locale, string>> = {};
	for (const row of rows) versions[row.locale as Locale] ??= String(row.slug);
	return versions;
}

const termIds = (value: unknown) =>
	String(value ?? "")
		.split("|")
		.filter(Boolean);

/** Optional companion of a glossary term: its page never depends on the blog. */
export async function blogForTerm(
	locale: Locale,
	term: string,
): Promise<BlogSummary[]> {
	try {
		const { rows } = await published([
			Query.equal("locale", locale),
			Query.contains("terms", [`|${term}|`]),
			Query.orderDesc("publishedAt"),
			Query.select(SUMMARY_FIELDS),
			Query.limit(5),
		]);
		return rows.map(summaryOf);
	} catch (error) {
		reportUnexpected("blog", error);
		return [];
	}
}

/** One entry per article; only a translated one lists alternates. */
export async function blogSitemapArticles(): Promise<
	{ path: string; lastmod: string; alternates?: LocaleAlternates }[]
> {
	const { rows } = await published([
		Query.orderDesc("publishedAt"),
		Query.orderDesc("$id"),
		Query.select(["$id", "locale", "slug", "groupKey", "updatedAt"]),
		Query.limit(1000),
	]);
	const groups = Map.groupBy(rows, (row) => String(row.groupKey));
	return rows.map((row) => {
		const siblings = (groups.get(String(row.groupKey)) ?? []).toReversed();
		const alternates = articleAlternates({
			...versionsOf(siblings),
			[String(row.locale)]: String(row.slug),
		});
		return {
			path: `/${row.locale}/blog/${row.slug}`,
			lastmod: String(row.updatedAt),
			...(alternates ? { alternates } : {}),
		};
	});
}
