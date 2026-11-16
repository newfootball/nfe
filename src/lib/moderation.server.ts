import { fenceAccounts } from "./account-lifecycle-anchor.server";
import { accountSuspensions } from "./account-suspension.server";
import "@tanstack/react-start/server-only";
import {
	AppwriteException,
	ID,
	type Models,
	Permission,
	Query,
	Role,
	TablesDB,
} from "node-appwrite";
import {
	AuthFailure,
	boundary,
	client,
	configuration,
	identity,
	mutation,
} from "./auth-context.server";
import type {
	AdminDashboard,
	AdminPage,
	AdminPostDTO,
	ReportDTO,
} from "./moderation-contract";
import {
	REPORT_QUOTA,
	reportQuotaReached,
	reportQuotaSince,
	spamScore,
} from "./moderation-contract";
import type {
	AdminPageInput,
	DecisionInput,
	PostDecisionInput,
	ReportInput,
} from "./moderation-input";
import { moderationTransaction, sameRevision } from "./moderation-transaction";
import { stageModerationNotification } from "./notification-outbox.server";
import type { Validated } from "./profile-input";

const adminACL = [Permission.read(Role.label("admin"))];
function connection(write = false) {
	const c = configuration(),
		databaseId = process.env.START_APPWRITE_DATABASE;
	const reader = process.env.START_APPWRITE_MODERATION_READER_KEY,
		writer = process.env.START_APPWRITE_MODERATION_WRITER_KEY;
	const key = write ? writer : reader;
	if (!databaseId || !key || key === c.key || reader === writer)
		throw new AuthFailure("unavailable");
	return { databaseId, db: new TablesDB(client(c).setKey(key)) };
}
async function admin() {
	const { viewer } = await identity();
	if (viewer.role !== "admin") throw new AuthFailure("forbidden");
	return viewer;
}
const get = (tableId: string, rowId: string) => {
	const c = connection();
	return c.db.getRow({ databaseId: c.databaseId, tableId, rowId });
};
async function visible(postId: string) {
	const c = configuration(),
		databaseId = process.env.START_APPWRITE_DATABASE;
	if (!databaseId) throw new AuthFailure("unavailable");
	const db = new TablesDB(client(c));
	const p = await db.getRow({ databaseId, tableId: "posts", rowId: postId });
	if (p.status !== "PUBLISHED") throw new AuthFailure("forbidden");
	const owner = await db.getRow({
		databaseId,
		tableId: "profiles",
		rowId: String(p.userId),
		queries: [Query.select(["isOnboarded"])],
	});
	if (!owner.isOnboarded) throw new AuthFailure("forbidden");
	return p;
}
async function atomic<T>(
	run: (db: TablesDB, databaseId: string, transactionId: string) => Promise<T>,
) {
	const { db, databaseId } = connection(true);
	return moderationTransaction(
		{
			begin: async () => (await db.createTransaction({ ttl: 60 })).$id,
			commit: (transactionId) =>
				db.updateTransaction({ transactionId, commit: true }),
			rollback: (transactionId) =>
				db.updateTransaction({ transactionId, rollback: true }),
		},
		(transactionId) => run(db, databaseId, transactionId),
	);
}
async function anchor(
	db: TablesDB,
	databaseId: string,
	tx: string,
	p: Models.DefaultRow,
) {
	// No unrelated business fields/dates change. This shared parent write makes concurrent
	// interaction, lifecycle and moderation transactions contend at commit.
	await db.updateRow({
		databaseId,
		tableId: "posts",
		rowId: p.$id,
		data: { status: p.status },
		transactionId: tx,
	});
	const now = await get("posts", p.$id);
	if (!sameRevision(p, now)) throw new AuthFailure("forbidden");
}
export function createReport(input: Validated<ReportInput>) {
	return boundary(async () => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { postId, reason, details } = input.data,
			p = await visible(postId),
			c = connection();
		const existing = await c.db.listRows({
			databaseId: c.databaseId,
			tableId: "signals",
			queries: [
				Query.equal("postId", postId),
				Query.equal("userId", viewer.id),
				Query.limit(1),
				Query.select(["$id"]),
			],
			total: false,
		});
		if (existing.rows.length) return { created: false, limited: false };
		// Per-account cap across all posts: one account cannot flood the queue
		// or push many posts past the spam thresholds on its own.
		const recent = await c.db.listRows({
			databaseId: c.databaseId,
			tableId: "signals",
			queries: [
				Query.equal("userId", viewer.id),
				Query.greaterThanEqual("createdAt", reportQuotaSince(Date.now())),
				Query.limit(REPORT_QUOTA.count),
				Query.select(["$id"]),
			],
			total: false,
		});
		if (reportQuotaReached(recent.rows.length))
			return { created: false, limited: true };
		await atomic(async (db, databaseId, tx) => {
			await fenceAccounts(tx, [viewer.id, String(p.userId)]);
			await anchor(db, databaseId, tx, p);
			const count = await c.db.listRows({
				databaseId,
				tableId: "signals",
				queries: [
					Query.equal("postId", postId),
					Query.limit(1),
					Query.select(["$id"]),
				],
				total: true,
			});
			const now = new Date().toISOString();
			await db.createRow({
				databaseId,
				tableId: "signals",
				rowId: ID.unique(),
				transactionId: tx,
				permissions: adminACL,
				data: {
					postId,
					userId: viewer.id,
					reason,
					details: details || null,
					status: "PENDING",
					createdAt: now,
					updatedAt: now,
				},
			});
			const score = spamScore(count.total + 1);
			// Legacy reporting never downgrades a preexisting score below the first threshold.
			if (score === "NONE") return;
			const previous = await c.db.listRows({
				databaseId,
				tableId: "post_private",
				queries: [Query.equal("$id", postId), Query.limit(1)],
				total: false,
			});
			if (previous.rows.length)
				await db.updateRow({
					databaseId,
					tableId: "post_private",
					rowId: postId,
					data: { spamScore: score },
					permissions: adminACL,
					transactionId: tx,
				});
			else
				await db.createRow({
					databaseId,
					tableId: "post_private",
					rowId: postId,
					data: { spamScore: score },
					permissions: adminACL,
					transactionId: tx,
				});
		});
		return { created: true, limited: false };
	});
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
		const [users, onboarded, posts, published, rejected, pending] =
			await Promise.all([
				count("profiles"),
				count("profiles", [Query.equal("isOnboarded", true)]),
				count("posts"),
				count("posts", [Query.equal("status", "PUBLISHED")]),
				count("posts", [Query.equal("status", "REJECTED")]),
				count("signals", [Query.equal("status", "PENDING")]),
			]);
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
				kind === "users" ? "profiles" : kind === "posts" ? "posts" : "signals";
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
		const r = await c.db.listRows({
				databaseId: c.databaseId,
				tableId,
				queries,
				total: false,
			}),
			rows = r.rows.slice(0, 20);
		const reports: ReportDTO[] =
			kind === "reports"
				? await Promise.all(
						rows.map(async (s) => {
							let p: Models.DefaultRow | null = null;
							try {
								p = await get("posts", String(s.postId));
							} catch (e) {
								if (!(e instanceof AppwriteException && e.code === 404))
									throw e;
							}
							return {
								id: s.$id,
								postId: String(s.postId),
								userId: String(s.userId),
								reason: s.reason,
								details: typeof s.details === "string" ? s.details : null,
								status: s.status,
								createdAt: String(s.createdAt),
								version: s.$updatedAt,
								post: p
									? {
											title: String(p.title),
											status: p.status ?? null,
											version: p.$updatedAt,
										}
									: null,
							};
						}),
					)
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
				};
			});
		}
		return {
			viewerId: viewer.id,
			reports,
			posts,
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
export function decideReport(input: Validated<DecisionInput>) {
	return boundary(async () => {
		mutation();
		const adminViewer = await admin();
		if (!input.valid) throw new AuthFailure("invalid");
		const { signalId, postId, operation, postVersion, signalVersion } =
			input.data;
		const s = await get("signals", signalId),
			p = await get("posts", postId);
		if (
			s.postId !== p.$id ||
			s.status !== "PENDING" ||
			s.$updatedAt !== signalVersion ||
			p.$updatedAt !== postVersion
		)
			throw new AuthFailure("forbidden");
		await atomic(async (db, databaseId, transactionId) => {
			await fenceAccounts(transactionId, [
				adminViewer.id,
				String(p.userId),
				String(s.userId),
			]);
			await anchor(db, databaseId, transactionId, p);
			await db.updateRow({
				databaseId,
				tableId: "signals",
				rowId: signalId,
				transactionId,
				data: { status: operation === "dismiss" ? "DISMISSED" : "REVIEWED" },
				permissions: adminACL,
			});
			const current = await get("signals", signalId);
			if (
				current.postId !== postId ||
				current.$updatedAt !== signalVersion ||
				current.status !== "PENDING"
			)
				throw new AuthFailure("forbidden");
			if (operation === "reject")
				await db.updateRow({
					databaseId,
					tableId: "posts",
					rowId: postId,
					transactionId,
					data: { status: "REJECTED" },
					permissions: [
						...adminACL,
						Permission.read(Role.user(String(p.userId))),
					],
				});
			const occurredAt = new Date().toISOString();
			await stageModerationNotification(transactionId, adminViewer.id, {
				version: 1,
				eventId: `REPORT_REVIEWED:${signalId}`,
				type: "REPORT_REVIEWED",
				recipientId: String(s.userId),
				targetId: postId,
				entityId: signalId,
				occurredAt,
			});
			if (operation === "reject")
				await stageModerationNotification(transactionId, adminViewer.id, {
					version: 1,
					eventId: `POST_REJECTED:${postId}:${postVersion}`,
					type: "POST_REJECTED",
					recipientId: String(p.userId),
					targetId: postId,
					entityId: postId,
					occurredAt,
				});
		});
		return { postId, signalId, operation };
	});
}
export function decidePost(input: Validated<PostDecisionInput>) {
	return boundary(async () => {
		mutation();
		const adminViewer = await admin();
		if (!input.valid) throw new AuthFailure("invalid");
		const { postId, operation, postVersion } = input.data;
		const p = await get("posts", postId);
		const from = operation === "reject" ? "PUBLISHED" : "REJECTED";
		if (p.status !== from || p.$updatedAt !== postVersion)
			throw new AuthFailure("forbidden");
		if (operation === "restore") {
			const owner = await get("profiles", String(p.userId));
			if (!owner.isOnboarded) throw new AuthFailure("forbidden");
		}
		await atomic(async (db, databaseId, transactionId) => {
			await fenceAccounts(transactionId, [adminViewer.id, String(p.userId)]);
			await anchor(db, databaseId, transactionId, p);
			await db.updateRow({
				databaseId,
				tableId: "posts",
				rowId: postId,
				transactionId,
				data: { status: operation === "reject" ? "REJECTED" : "PUBLISHED" },
				permissions:
					operation === "reject"
						? [...adminACL, Permission.read(Role.user(String(p.userId)))]
						: [Permission.read(Role.any())],
			});
			const type = operation === "reject" ? "POST_REJECTED" : "POST_RESTORED";
			await stageModerationNotification(transactionId, adminViewer.id, {
				version: 1,
				eventId: `${type}:${postId}:${postVersion}`,
				type,
				recipientId: String(p.userId),
				targetId: postId,
				entityId: postId,
				occurredAt: new Date().toISOString(),
			});
		});
		return { postId, operation };
	});
}
