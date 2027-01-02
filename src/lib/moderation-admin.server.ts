import { accountSuspensions } from "./account-suspension.server";
import "@tanstack/react-start/server-only";
import { type Models, Query } from "node-appwrite";
import { accountIds, accountNames, accountRef } from "./admin-names";
import { AuthFailure, boundary, isAppwrite } from "./auth-context.server";
import { imageDTO, type MessageImage } from "./message-image-policy";
import { imageTable } from "./message-image-store.server";
import type {
	AdminContentReportDTO,
	AdminDashboard,
	AdminPage,
	AdminPostDTO,
	ReportDTO,
} from "./moderation-contract";
import { admin, connection, get } from "./moderation-db.server";
import type { AdminPageInput } from "./moderation-input";
import type { Validated } from "./profile-input";

// A decided report no longer opens the image (message-images.server.ts).
const pendingMessage = (report: Models.DefaultRow) =>
	report.targetType === "MESSAGE" && report.status === "PENDING";
async function reportedImages(
	c: ReturnType<typeof connection>,
	messageIds: string[],
) {
	if (!messageIds.length) return new Map<string, MessageImage>();
	try {
		const { rows } = await c.db.listRows({
			databaseId: c.databaseId,
			tableId: imageTable,
			queries: [
				Query.equal("$id", [...new Set(messageIds)]),
				Query.limit(messageIds.length),
			],
			total: false,
		});
		return new Map(rows.map((row) => [row.$id, imageDTO(row)]));
	} catch (e) {
		if (isAppwrite(e, 404)) return new Map<string, MessageImage>();
		throw e;
	}
}
export function dashboard() {
	return boundary(async (): Promise<AdminDashboard> => {
		const viewer = await admin(),
			c = connection();
		const count = async (tableId: string, queries: string[] = []) =>
			(
				await c.db.listRows({
					databaseId: c.databaseId,
					tableId,
					queries: [...queries, Query.select(["$id"]), Query.limit(1)],
					total: true,
				})
			).total;
		const [users, onboarded, posts, published, rejected, signals, content] =
			await Promise.all([
				count("profiles"),
				count("profiles", [Query.equal("isOnboarded", true)]),
				count("posts"),
				count("posts", [Query.equal("status", "PUBLISHED")]),
				count("posts", [Query.equal("status", "REJECTED")]),
				count("signals", [Query.equal("status", "PENDING")]),
				// content_reports exists once safety-v1 is applied.
				count("content_reports", [Query.equal("status", "PENDING")]).catch(
					(e) => {
						if (isAppwrite(e, 404)) return 0;
						throw e;
					},
				),
			]);
		const pending = signals + content;
		return {
			viewerId: viewer.id,
			users,
			onboarded,
			posts,
			published,
			rejected,
			pending,
		};
	});
}
export function listAdmin(input: Validated<AdminPageInput>) {
	return boundary(async (): Promise<AdminPage> => {
		const viewer = await admin();
		if (!input.valid) throw new AuthFailure("invalid");
		const { kind, q, status, cursor } = input.data,
			c = connection(),
			tableId =
				kind === "users"
					? "profiles"
					: kind === "posts"
						? "posts"
						: kind === "content"
							? "content_reports"
							: "signals";
		const queries = [
			Query.orderDesc("createdAt"),
			Query.orderDesc("$id"),
			Query.limit(21),
		];
		if (cursor) queries.push(Query.cursorAfter(cursor));
		if (kind === "reports") {
			queries.push(Query.equal("status", status));
			// Exact post/user ID search is bounded and uses existing accepted indexes.
			if (q) queries.push(Query.equal("postId", q));
			queries.push(
				Query.select([
					"$id",
					"$updatedAt",
					"postId",
					"userId",
					"reason",
					"details",
					"status",
					"createdAt",
				]),
			);
		} else if (kind === "content") {
			queries.push(Query.equal("status", status));
			// Exact reported-account search uses the target_user index.
			if (q) queries.push(Query.equal("targetUserId", q));
			queries.push(
				Query.select([
					"$id",
					"$updatedAt",
					"targetType",
					"targetId",
					"targetUserId",
					"userId",
					"reason",
					"details",
					"excerpt",
					"status",
					"createdAt",
				]),
			);
		} else if (kind === "posts") {
			queries.push(Query.equal("status", status));
			if (q) queries.push(Query.equal("$id", q));
			queries.push(
				Query.select([
					"$id",
					"$updatedAt",
					"title",
					"userId",
					"status",
					"createdAt",
					"publishedAt",
				]),
			);
		} else {
			if (q)
				queries.push(
					Query.startsWith(
						"nameFolded",
						q.normalize("NFC").toLocaleLowerCase("fr"),
					),
				);
			queries.push(
				Query.select(["$id", "name", "userType", "isOnboarded", "createdAt"]),
			);
		}
		let r: Models.RowList<Models.DefaultRow>;
		try {
			r = await c.db.listRows({
				databaseId: c.databaseId,
				tableId,
				queries,
				total: false,
			});
		} catch (e) {
			// Before safety-v1 is applied the content queue is empty.
			if (kind !== "content" || !isAppwrite(e, 404)) throw e;
			r = { total: 0, rows: [] };
		}
		const rows = r.rows.slice(0, 20);
		const reportPosts =
			kind === "reports"
				? await Promise.all(
						rows.map(async (s) => {
							try {
								return await get("posts", String(s.postId));
							} catch (e) {
								if (!isAppwrite(e, 404)) throw e;
								return null;
							}
						}),
					)
				: [];
		const ids =
			kind === "reports"
				? accountIds([
						...rows.map((s) => String(s.userId)),
						...reportPosts.map((p) => (p ? String(p.userId) : null)),
					])
				: kind === "content"
					? accountIds(
							rows.flatMap((s) => [
								String(s.targetUserId),
								typeof s.userId === "string" ? s.userId : null,
							]),
						)
					: kind === "posts"
						? accountIds(rows.map((p) => String(p.userId)))
						: [];
		// Admin views show every account by name; deleted profiles fall back to their ID.
		const names = ids.length
			? accountNames(
					(
						await c.db.listRows({
							databaseId: c.databaseId,
							tableId: "profiles",
							queries: [
								Query.equal("$id", ids),
								Query.select(["$id", "name"]),
								Query.limit(ids.length),
							],
							total: false,
						})
					).rows,
				)
			: new Map<string, string | null>();
		const images = await reportedImages(
			c,
			kind === "content"
				? rows.filter(pendingMessage).map((s) => String(s.targetId))
				: [],
		);
		const contentReports: AdminContentReportDTO[] =
			kind === "content"
				? rows.map((s) => {
						const userId = typeof s.userId === "string" ? s.userId : null;
						return {
							id: s.$id,
							targetType: s.targetType,
							targetId: String(s.targetId),
							targetUserId: String(s.targetUserId),
							userId,
							reason: s.reason,
							details: typeof s.details === "string" ? s.details : null,
							excerpt: typeof s.excerpt === "string" ? s.excerpt : null,
							status: s.status,
							createdAt: String(s.createdAt),
							version: s.$updatedAt,
							reporter: userId ? accountRef(names, userId) : null,
							target: accountRef(names, String(s.targetUserId)),
							image: pendingMessage(s)
								? (images.get(String(s.targetId)) ?? null)
								: null,
						};
					})
				: [];
		const reports: ReportDTO[] =
			kind === "reports"
				? rows.map((s, i) => {
						const p = reportPosts[i];
						return {
							id: s.$id,
							postId: String(s.postId),
							userId: String(s.userId),
							reason: s.reason,
							details: typeof s.details === "string" ? s.details : null,
							status: s.status,
							createdAt: String(s.createdAt),
							version: s.$updatedAt,
							reporter: accountRef(names, String(s.userId)),
							post: p
								? {
										title: String(p.title),
										status: p.status ?? null,
										version: p.$updatedAt,
										author: accountRef(names, String(p.userId)),
									}
								: null,
						};
					})
				: [];
		const suspensions =
			kind === "users"
				? await accountSuspensions(rows.map((p) => p.$id))
				: new Map();
		let posts: AdminPostDTO[] = [];
		if (kind === "posts" && rows.length) {
			const scores = await c.db.listRows({
				databaseId: c.databaseId,
				tableId: "post_private",
				queries: [
					Query.equal(
						"$id",
						rows.map((p) => p.$id),
					),
					Query.limit(rows.length),
				],
				total: false,
			});
			const score = new Map(
				scores.rows.map((r) => [r.$id, r.spamScore as string | null]),
			);
			posts = rows.map((p) => {
				const s = score.get(p.$id);
				return {
					id: p.$id,
					title: String(p.title),
					userId: String(p.userId),
					status: p.status,
					createdAt: String(p.createdAt),
					publishedAt: typeof p.publishedAt === "string" ? p.publishedAt : null,
					spamScore: s === "SUSPECT" || s === "SPAM" ? s : "NONE",
					version: p.$updatedAt,
					author: accountRef(names, String(p.userId)),
				};
			});
		}
		return {
			viewerId: viewer.id,
			reports,
			posts,
			contentReports,
			users:
				kind === "users"
					? rows.map((p) => ({
							id: p.$id,
							name: typeof p.name === "string" ? p.name : null,
							userType: String(p.userType),
							isOnboarded: p.isOnboarded === true,
							createdAt: String(p.createdAt),
							suspension: suspensions.get(p.$id) ?? null,
						}))
					: [],
			nextCursor: r.rows.length > 20 ? rows[19]!.$id : null,
		};
	});
}
