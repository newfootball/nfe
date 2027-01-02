import "@tanstack/react-start/server-only";
import { Permission, Query, Role } from "node-appwrite";
import {
	appwriteDatabaseId,
	configuration,
	isAppwrite,
	roleDB,
} from "./auth-context.server";
import { rehostImages } from "./blog-images.server";
import { blogTableId } from "./blog-read.server";
import {
	type BlogContent,
	type BlogStore,
	handlePushRank,
} from "./pushrank.server";
import { reportUnexpected } from "./server-failure.server";
import { resetSitemapCache } from "./sitemap.server";

const ID = /^[0-9a-f]{32}$/;
const permissions = (visible: boolean) =>
	visible ? [Permission.read(Role.any())] : [];

function columns(content: BlogContent) {
	return {
		title: content.title,
		metaTitle: content.metaTitle,
		description: content.description,
		blocks: JSON.stringify(content.blocks),
		terms: content.terms.length ? `|${content.terms.join("|")}|` : null,
		readingMinutes: content.readingMinutes,
		coverUrl: content.cover?.url ?? null,
		coverAlt: content.cover?.alt ?? null,
		coverWidth: content.cover?.width ?? null,
		coverHeight: content.cover?.height ?? null,
		updatedAt: new Date().toISOString(),
	};
}

function blogStore(): BlogStore {
	const db = roleDB("START_APPWRITE_BLOG_WRITER_KEY", { distinctFrom: "all" });
	const table = { databaseId: appwriteDatabaseId(), tableId: blogTableId };
	return {
		async find(id) {
			if (!ID.test(id)) return null;
			try {
				const row = await db.getRow({ ...table, rowId: id });
				return {
					id,
					locale: row.locale,
					slug: row.slug,
					published: row.published,
				};
			} catch (error) {
				// A missing table must answer 500, never "unknown article".
				if (isAppwrite(error, 404) && error.type === "row_not_found")
					return null;
				throw error;
			}
		},
		async groupOf(ids) {
			const known = ids.filter((id) => ID.test(id)).slice(0, 20);
			if (!known.length) return null;
			const { rows } = await db.listRows({
				...table,
				total: false,
				queries: [
					Query.equal("$id", known),
					Query.orderAsc("publishedAt"),
					Query.select(["$id", "groupKey"]),
					Query.limit(1),
				],
			});
			return rows[0] ? String(rows[0].groupKey) : null;
		},
		async slugsStartingWith(locale, base) {
			const { rows } = await db.listRows({
				...table,
				total: false,
				queries: [
					Query.equal("locale", locale),
					Query.startsWith("slug", base),
					Query.select(["$id", "slug"]),
					Query.limit(500),
				],
			});
			return new Set(rows.map((row) => String(row.slug)));
		},
		async create({ id, locale, slug, groupKey, published, content }) {
			const data = columns(content);
			try {
				await db.createRow({
					...table,
					rowId: id,
					data: {
						...data,
						locale,
						slug,
						groupKey,
						published,
						publishedAt: data.updatedAt,
					},
					permissions: permissions(published),
				});
				return "created";
			} catch (error) {
				if (isAppwrite(error, 409)) return "conflict";
				throw error;
			}
		},
		async update(id, content, published, groupKey) {
			await db.updateRow({
				...table,
				rowId: id,
				data: {
					...columns(content),
					published,
					...(groupKey ? { groupKey } : {}),
				},
				permissions: permissions(published),
			});
		},
		async unpublish(id) {
			await db.updateRow({
				...table,
				rowId: id,
				data: { published: false },
				permissions: permissions(false),
			});
		},
	};
}

export function pushRankWebhook(request: Request) {
	const report = (error: unknown) => reportUnexpected("pushrank", error);
	return handlePushRank(request, {
		secret: process.env.START_APPWRITE_BLOG_WRITER_KEY
			? process.env.START_PUSHRANK_WEBHOOK_SECRET
			: undefined,
		origin: () => configuration().origin,
		store: blogStore,
		rehost: (urls) => rehostImages(urls, report),
		changed: resetSitemapCache,
		report,
	});
}
