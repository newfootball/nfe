import "@tanstack/react-start/server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
	type BlogBlock,
	blocksText,
	inlineText,
	readingMinutes,
	slugify,
	uniqueSlug,
} from "./blog-blocks";
import { blocksFromHtml } from "./blog-html.server";
import { glossaryMentions } from "./legal";
import type { Locale } from "./messages";

const CONTRACT_VERSION = "2026-07";
const MAX_BODY_BYTES = 2_000_000;
const MAX_CLOCK_SKEW_S = 300;
export const MAX_BLOCKS_JSON = 400_000;
const MAX_DESCRIPTION = 300;

type BlogCover = {
	url: string;
	alt: string;
	width: number;
	height: number;
};
export type BlogContent = {
	title: string;
	metaTitle: string;
	description: string;
	blocks: BlogBlock[];
	terms: string[];
	readingMinutes: number;
	cover: BlogCover | null;
};
type StoredArticle = { id: string; locale: Locale; slug: string };
export type BlogStore = {
	find(id: string): Promise<(StoredArticle & { published: boolean }) | null>;
	/** Translation group shared by the first of these articles that exists. */
	groupOf(ids: string[]): Promise<string | null>;
	slugsStartingWith(locale: Locale, base: string): Promise<Set<string>>;
	/** "conflict": the id or the slug was taken meanwhile. */
	create(
		article: StoredArticle & {
			groupKey: string;
			published: boolean;
			content: BlogContent;
		},
	): Promise<"created" | "conflict">;
	update(
		id: string,
		content: BlogContent,
		published: boolean,
		groupKey: string | null,
	): Promise<void>;
	unpublish(id: string): Promise<void>;
};
export type RehostedImage = { url: string; width: number; height: number };
type PushRankDeps = {
	secret: string | undefined;
	origin: () => string;
	store: () => BlogStore;
	/** Copies images to our storage; a missing entry means "no image". */
	rehost: (urls: string[]) => Promise<Map<string, RehostedImage>>;
	changed: () => void;
	report: (error: unknown) => void;
	now?: () => number;
};

const optional = (max: number) =>
	z
		.string()
		.nullish()
		.transform((value) => (value ?? "").trim().slice(0, max));
const remoteId = z
	.union([z.string(), z.number()])
	.transform((value) => String(value).slice(0, 255));
const link = z.object({ remote_post_id: remoteId.nullish() });
const ArticleSchema = z.object({
	title: z
		.string()
		.trim()
		.min(1)
		.transform((value) => value.slice(0, 300)),
	content: z.string(),
	slug: optional(200),
	language: optional(35),
	translation_of: link.nullish(),
	translations: z.array(link).nullish(),
	excerpt: optional(2000),
	status: optional(40),
	meta_title: optional(300),
	meta_description: optional(2000),
	featured_image_url: optional(2000),
	featured_image_alt: optional(500),
});
type Article = z.infer<typeof ArticleSchema>;
const EventSchema = z.discriminatedUnion("action", [
	ArticleSchema.extend({ action: z.literal("create") }),
	ArticleSchema.extend({
		action: z.literal("update"),
		remote_post_id: remoteId,
	}),
	z.object({ action: z.literal("unpublish"), remote_post_id: remoteId }),
	z.object({ action: z.literal("delete"), remote_post_id: remoteId }),
]);

function json(status: number, body: Record<string, unknown>) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
const failure = (status: number, error: string) => json(status, { error });

/** HMAC-SHA256 of `{timestamp}.{raw body}`, compared in constant time. */
function validSignature(
	secret: string,
	header: string | null,
	timestamp: string,
	body: Uint8Array,
) {
	const hex = header?.match(/^sha256=([0-9a-f]{64})$/i)?.[1];
	if (!hex) return false;
	const expected = createHmac("sha256", secret)
		.update(`${timestamp}.`)
		.update(body)
		.digest();
	return timingSafeEqual(expected, Buffer.from(hex, "hex"));
}

function fresh(timestamp: string, now: number) {
	return (
		/^\d{1,12}$/.test(timestamp) &&
		Math.abs(now / 1000 - Number(timestamp)) <= MAX_CLOCK_SKEW_S
	);
}

async function readBody(request: Request) {
	if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES)
		return null;
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of request.body ?? []) {
		size += chunk.byteLength;
		if (size > MAX_BODY_BYTES) return null;
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

function parseJson(body: Buffer): Record<string, unknown> | null {
	try {
		const value: unknown = JSON.parse(body.toString("utf8"));
		return value && typeof value === "object" && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

/** BCP 47 tag to a site locale; a missing language is the default one. */
export function articleLocale(language: string): Locale | null {
	if (!language) return "fr";
	const primary = language.toLowerCase().split(/[-_]/)[0];
	return primary === "fr" || primary === "en" ? primary : null;
}

function summary(text: string) {
	const flat = text.replace(/\s+/g, " ").trim();
	if (flat.length <= MAX_DESCRIPTION) return flat;
	const cut = flat.slice(0, MAX_DESCRIPTION - 1);
	const space = cut.lastIndexOf(" ");
	return `${cut.slice(0, space > 0 ? space : undefined)}…`;
}

/** The page already shows the title and the cover above the content. */
function withoutRepeats(blocks: BlogBlock[], title: string, cover: string) {
	const same = (a: string, b: string) =>
		a.trim().toLowerCase() === b.trim().toLowerCase();
	const first = blocks[0];
	const body =
		first?.type === "heading" && same(inlineText(first.children), title)
			? blocks.slice(1)
			: blocks;
	const lead = body[0];
	return lead?.type === "image" && lead.src === cover ? body.slice(1) : body;
}

async function toContent(
	article: Article,
	locale: Locale,
	rehost: PushRankDeps["rehost"],
): Promise<BlogContent | null> {
	const coverUrl = article.featured_image_url;
	const blocks = withoutRepeats(
		blocksFromHtml(article.content),
		article.title,
		coverUrl,
	);
	const text = blocksText(blocks);
	if (!text.trim()) return null;
	const sources = blocks.flatMap((b) => (b.type === "image" ? [b.src] : []));
	const hosted = await rehost([
		...new Set([...(coverUrl ? [coverUrl] : []), ...sources]),
	]);
	const cover = hosted.get(coverUrl);
	return {
		title: article.title,
		metaTitle: article.meta_title || article.title,
		description: summary(article.meta_description || article.excerpt || text),
		blocks: blocks.flatMap((block): BlogBlock[] => {
			if (block.type !== "image") return [block];
			const image = hosted.get(block.src);
			return image
				? [
						{
							...block,
							src: image.url,
							width: image.width,
							height: image.height,
						},
					]
				: [];
		}),
		terms: glossaryMentions(locale, `${article.title}\n${text}`),
		readingMinutes: readingMinutes(blocks),
		cover: cover ? { ...cover, alt: article.featured_image_alt } : null,
	};
}

const isPublished = (article: Article) =>
	!article.status || article.status === "publish";
const fits = (content: BlogContent) =>
	JSON.stringify(content.blocks).length <= MAX_BLOCKS_JSON;
const related = (article: Article) =>
	[article.translation_of, ...(article.translations ?? [])].flatMap((item) =>
		item?.remote_post_id ? [item.remote_post_id] : [],
	);

/** A repeated delivery carries the same key, hence the same article id. */
export function articleId(idempotencyKey: string) {
	return createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 32);
}

async function createArticle(deps: PushRankDeps, key: string, input: Article) {
	const store = deps.store();
	const id = articleId(key);
	const reply = (status: number, article: StoredArticle) =>
		json(status, { id: article.id, url: articleUrl(deps.origin(), article) });
	const known = await store.find(id);
	if (known)
		// The key names the PushRank article: sent again once hidden, it is republished.
		return known.published ? reply(200, known) : updateArticle(deps, id, input);
	const locale = articleLocale(input.language);
	if (!locale) return failure(422, "unsupported_language");
	const content = await toContent(input, locale, deps.rehost);
	if (!content) return failure(422, "empty_content");
	if (!fits(content)) return failure(422, "content_too_large");
	const groupKey = (await store.groupOf(related(input))) ?? id;
	const base = slugify(input.slug) || slugify(input.title) || "article";
	for (let attempt = 0; attempt < 5; attempt++) {
		const slug = uniqueSlug(base, await store.slugsStartingWith(locale, base));
		const article = { id, locale, slug };
		const published = isPublished(input);
		const result = await store.create({
			...article,
			groupKey,
			published,
			content,
		});
		if (result === "created") {
			deps.changed();
			return reply(201, article);
		}
		const twin = await store.find(id);
		if (twin) return reply(200, twin);
	}
	throw new Error("No free slug");
}

async function updateArticle(deps: PushRankDeps, id: string, input: Article) {
	const store = deps.store();
	const current = await store.find(id);
	if (!current) return failure(404, "not_found");
	const content = await toContent(input, current.locale, deps.rehost);
	if (!content) return failure(422, "empty_content");
	if (!fits(content)) return failure(422, "content_too_large");
	// Published URLs are stable: an update never changes the slug or language.
	const others = related(input).filter((other) => other !== id);
	await store.update(
		id,
		content,
		isPublished(input),
		await store.groupOf(others),
	);
	deps.changed();
	return json(200, { id, url: articleUrl(deps.origin(), current) });
}

async function hideArticle(deps: PushRankDeps, id: string) {
	const store = deps.store();
	if (!(await store.find(id))) return failure(404, "not_found");
	await store.unpublish(id);
	deps.changed();
	return json(200, { id });
}

function articleUrl(origin: string, { locale, slug }: StoredArticle) {
	return new URL(`/${locale}/blog/${slug}`, origin).href;
}

/** PushRank custom CMS webhook; see docs/blog-pushrank.md. */
export async function handlePushRank(request: Request, deps: PushRankDeps) {
	if (!deps.secret) return failure(503, "not_configured");
	const body = await readBody(request);
	if (!body) return failure(413, "too_large");
	const timestamp = request.headers.get("x-pushrank-timestamp") ?? "";
	const signature = request.headers.get("x-pushrank-signature");
	if (
		!validSignature(deps.secret, signature, timestamp, body) ||
		!fresh(timestamp, deps.now?.() ?? Date.now())
	)
		return failure(401, "invalid_signature");
	const payload = parseJson(body);
	if (!payload) return failure(400, "invalid_json");
	if (payload.version !== CONTRACT_VERSION)
		return failure(400, "unsupported_version");
	if (payload.test === true) return json(200, { ok: true });
	const event = EventSchema.safeParse(payload);
	if (!event.success) return failure(422, "invalid_payload");
	try {
		const { data } = event;
		if (data.action === "create") {
			const key = request.headers.get("x-pushrank-idempotency-key")?.trim();
			if (!key) return failure(400, "missing_idempotency_key");
			return await createArticle(deps, key, data);
		}
		return data.action === "update"
			? await updateArticle(deps, data.remote_post_id, data)
			: await hideArticle(deps, data.remote_post_id);
	} catch (error) {
		deps.report(error);
		return failure(500, "unavailable");
	}
}
