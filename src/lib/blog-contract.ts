import { z } from "zod/mini";
import type { BlogBlock } from "./blog-blocks";
import type { Locale } from "./messages";
import type { LocaleAlternates } from "./seo";

export const BLOG_PAGE_SIZE = 12;
const MAX_PAGE = 400;

export type BlogImage = {
	url: string;
	alt: string;
	width: number;
	height: number;
};
export type BlogSummary = {
	slug: string;
	title: string;
	description: string;
	readingMinutes: number;
	publishedAt: string;
	cover: BlogImage | null;
};
export type BlogArticle = BlogSummary & {
	metaTitle: string;
	updatedAt: string;
	blocks: BlogBlock[];
	/** Glossary terms the article uses, in its own language. */
	terms: string[];
	/** Published slug of each language version, this one included. */
	versions: Partial<Record<Locale, string>>;
};
export type BlogPage = { articles: BlogSummary[]; page: number; pages: number };

const locale = z.enum(["fr", "en"]);
const key = z.string().check(z.regex(/^[a-z0-9-]{1,120}$/));
export const BlogPageSchema = z.strictObject({
	locale,
	page: z.int().check(z.minimum(1), z.maximum(MAX_PAGE)),
});
export const BlogArticleSchema = z.strictObject({ locale, slug: key });
export const BlogTermSchema = z.strictObject({ locale, term: key });

/** `?page=` from the URL; the first page has no parameter. */
export function blogPageSearch(search: Record<string, unknown>): {
	page?: number;
} {
	const page = Number(search.page);
	return Number.isInteger(page) && page > 1 && page <= MAX_PAGE ? { page } : {};
}

/** hreflang links exist only between two published versions. */
export function articleAlternates(
	versions: BlogArticle["versions"],
): LocaleAlternates | null {
	const { fr, en } = versions;
	if (!fr || !en) return null;
	return {
		fr: `/fr/blog/${fr}`,
		en: `/en/blog/${en}`,
		default: `/fr/blog/${fr}`,
	};
}
