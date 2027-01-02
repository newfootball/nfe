import "@tanstack/react-start/server-only";
import { getCookie } from "@tanstack/react-start/server";
import { ID, type Models, Query, TablesDB } from "node-appwrite";
import {
	fenceAccounts,
	isAccountActive,
} from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	appwriteDatabaseId,
	boundary,
	client,
	configuration,
	identity,
	isAppwrite,
	mutation,
	roleDB,
	withTransaction,
} from "./auth-context.server";
import { retryInteraction } from "./interactions-concurrency";
import {
	connection as interactionConnection,
	visible as visiblePost,
} from "./interactions-db.server";
import { purgeQuietly } from "./media-purge.server";
import {
	messageImageRow,
	pendingReportOn,
	releaseMessageImage,
} from "./message-image-store.server";
import {
	REPORT_QUOTA,
	reportQuotaReached,
	reportQuotaSince,
} from "./moderation-contract";
import {
	admin,
	adminACL,
	connection as moderationConnection,
} from "./moderation-db.server";
import type { Validated } from "./profile-input";
import {
	BLOCK_LIMIT,
	type BlockPage,
	type BlockState,
	type ContentReportResult,
	reportExcerpt,
} from "./safety-contract";
import type {
	BlockInput,
	BlockListInput,
	ContentDecisionInput,
	ContentReportInput,
	ContentReportTarget,
} from "./safety-input";

type Db = Pick<
	TablesDB,
	| "getRow"
	| "listRows"
	| "createRow"
	| "updateRow"
	| "deleteRow"
	| "createTransaction"
	| "updateTransaction"
>;
type ReadDb = Pick<TablesDB, "listRows">;
const BLOCKS = "blocks",
	REPORTS = "content_reports";

// Blocks are server-only rows; the follow writer key already owns the social
// graph, so it also writes block edges. Visibility checks run on every signed-in
// read and only need rows.read, which the feed reader key carries.
const blockDB = () => roleDB("START_APPWRITE_FOLLOW_WRITER_KEY");
const blockReader = () => roleDB("START_APPWRITE_FEED_READER_KEY");

/** Accounts among `ids` that `viewerId` blocked or that blocked `viewerId`. */
export async function blockedAmongWith(
	db: ReadDb,
	databaseId: string,
	viewerId: string,
	ids: readonly string[],
) {
	const others = [...new Set(ids)].filter((id) => id !== viewerId),
		hidden = new Set<string>();
	for (let i = 0; i < others.length; i += 50) {
		const chunk = others.slice(i, i + 50);
		let rows: Models.DefaultRow[];
		try {
			rows = (
				await db.listRows({
					databaseId,
					tableId: BLOCKS,
					queries: [
						Query.or([
							Query.and([
								Query.equal("blockerId", viewerId),
								Query.equal("blockedId", chunk),
							]),
							Query.and([
								Query.equal("blockedId", viewerId),
								Query.equal("blockerId", chunk),
							]),
						]),
						Query.select(["blockerId", "blockedId"]),
						Query.limit(chunk.length * 2),
					],
					total: false,
				})
			).rows;
		} catch (e) {
			// Before safety-v1 is applied no block can exist.
			if (isAppwrite(e, 404)) return hidden;
			throw e;
		}
		for (const row of rows)
			hidden.add(
				String(row.blockerId === viewerId ? row.blockedId : row.blockerId),
			);
	}
	return hidden;
}
export function blockedAmong(viewerId: string | null, ids: readonly string[]) {
	if (!viewerId || !ids.length) return Promise.resolve(new Set<string>());
	return blockedAmongWith(blockReader(), appwriteDatabaseId(), viewerId, ids);
}
async function edgeWith(
	db: ReadDb,
	databaseId: string,
	blockerId: string,
	blockedId: string,
) {
	try {
		const r = await db.listRows({
			databaseId,
			tableId: BLOCKS,
			queries: [
				Query.equal("blockerId", blockerId),
				Query.equal("blockedId", blockedId),
				Query.select(["$id"]),
				Query.limit(1),
			],
			total: false,
		});
		return r.rows[0] ?? null;
	} catch (e) {
		if (isAppwrite(e, 404)) return null;
		throw e;
	}
}
/** True when `blockerId` blocked `blockedId` (one direction only). */
export async function hasBlocked(blockerId: string, blockedId: string) {
	return !!(await edgeWith(
		blockReader(),
		appwriteDatabaseId(),
		blockerId,
		blockedId,
	));
}
/** Signed-in viewer id, or null for anonymous and expired sessions. */
export async function optionalViewerId() {
	if (!getCookie(configuration().cookie.name)) return null;
	try {
		return (await identity()).viewer.id;
	} catch (e) {
		if (e instanceof AuthFailure && e.reason === "unauthorized") return null;
		throw e;
	}
}

export type BlockServices = {
	checkOrigin: () => unknown;
	viewer: () => Promise<{ id: string }>;
	db: Db;
	databaseId: string;
	/** Onboarded and active profile: only those can be blocked. */
	visible: (id: string) => Promise<boolean>;
	profiles: (
		ids: string[],
	) => Promise<Map<string, { name: string | null; image: string | null }>>;
	fence: (transactionId: string, ids: string[]) => Promise<unknown>;
	now: () => number;
};
export async function setBlockWith(
	input: Validated<BlockInput>,
	s: BlockServices,
): Promise<BlockState> {
	s.checkOrigin();
	const viewer = await s.viewer();
	if (!input.valid) throw new AuthFailure("invalid");
	const { id, blocked } = input.data;
	if (id === viewer.id) throw new AuthFailure("forbidden");
	const existing = await edgeWith(s.db, s.databaseId, viewer.id, id);
	if (!blocked) {
		if (existing)
			try {
				await s.db.deleteRow({
					databaseId: s.databaseId,
					tableId: BLOCKS,
					rowId: existing.$id,
				});
			} catch (e) {
				if (!isAppwrite(e, 404)) throw e;
			}
		return { targetId: id, blocked: false };
	}
	if (existing) return { targetId: id, blocked: true };
	if (!(await s.visible(id))) throw new AuthFailure("forbidden");
	const count = await s.db.listRows({
		databaseId: s.databaseId,
		tableId: BLOCKS,
		queries: [
			Query.equal("blockerId", viewer.id),
			Query.select(["$id"]),
			Query.limit(1),
		],
		total: true,
	});
	if (count.total >= BLOCK_LIMIT) throw new AuthFailure("forbidden");
	const follows = await s.db.listRows({
		databaseId: s.databaseId,
		tableId: "follows",
		queries: [
			Query.or([
				Query.and([
					Query.equal("followerId", viewer.id),
					Query.equal("followingId", id),
				]),
				Query.and([
					Query.equal("followerId", id),
					Query.equal("followingId", viewer.id),
				]),
			]),
			Query.select(["$id"]),
			Query.limit(2),
		],
		total: false,
	});
	try {
		await withTransaction(s.db, async (transactionId) => {
			await s.fence(transactionId, [viewer.id, id]);
			await s.db.createRow({
				databaseId: s.databaseId,
				tableId: BLOCKS,
				rowId: ID.unique(),
				transactionId,
				data: {
					blockerId: viewer.id,
					blockedId: id,
					createdAt: new Date(s.now()).toISOString(),
				},
				permissions: [],
			});
			// A block ends the relationship in both directions.
			for (const edge of follows.rows)
				await s.db.deleteRow({
					databaseId: s.databaseId,
					tableId: "follows",
					rowId: edge.$id,
					transactionId,
				});
		});
	} catch (e) {
		// The unique pair index turns a concurrent duplicate into a replay.
		if (!isAppwrite(e, 409)) throw e;
		if (!(await edgeWith(s.db, s.databaseId, viewer.id, id))) throw e;
	}
	return { targetId: id, blocked: true };
}
export async function listBlocksWith(
	input: Validated<BlockListInput>,
	s: BlockServices,
): Promise<BlockPage> {
	const viewer = await s.viewer();
	if (!input.valid) throw new AuthFailure("invalid");
	const queries = [
		Query.equal("blockerId", viewer.id),
		Query.orderDesc("createdAt"),
		Query.orderDesc("$id"),
		Query.limit(21),
		Query.select(["$id", "blockedId", "createdAt"]),
	];
	if (input.data.cursor) queries.push(Query.cursorAfter(input.data.cursor));
	let rows: Models.DefaultRow[];
	try {
		rows = (
			await s.db.listRows({
				databaseId: s.databaseId,
				tableId: BLOCKS,
				queries,
				total: false,
			})
		).rows;
	} catch (e) {
		if (isAppwrite(e, 404) && !input.data.cursor)
			return { viewerId: viewer.id, accounts: [], nextCursor: null };
		throw e;
	}
	const page = rows.slice(0, 20),
		profiles = await s.profiles(page.map((r) => String(r.blockedId)));
	return {
		viewerId: viewer.id,
		accounts: page.map((r) => {
			const id = String(r.blockedId),
				p = profiles.get(id);
			return {
				id,
				name: p?.name ?? null,
				image: p?.image ?? null,
				createdAt: new Date(String(r.createdAt)).toISOString(),
			};
		}),
		nextCursor: rows.length > 20 ? (page.at(-1)?.$id ?? null) : null,
	};
}

type ReportTargetRow = { userId: string; excerpt: string | null };
export type ReportServices = {
	checkOrigin: () => unknown;
	viewer: () => Promise<{ id: string }>;
	db: Db;
	databaseId: string;
	/** Resolves a target the reporter can see; throws AuthFailure("forbidden") otherwise. */
	resolve: (
		type: ContentReportTarget,
		id: string,
		viewerId: string,
	) => Promise<ReportTargetRow>;
	fence: (transactionId: string, ids: string[]) => Promise<unknown>;
	now: () => number;
};
export async function createContentReportWith(
	input: Validated<ContentReportInput>,
	s: ReportServices,
): Promise<ContentReportResult> {
	s.checkOrigin();
	const viewer = await s.viewer();
	if (!input.valid) throw new AuthFailure("invalid");
	const { targetType, targetId, reason, details } = input.data;
	const target = await s.resolve(targetType, targetId, viewer.id);
	if (target.userId === viewer.id) throw new AuthFailure("forbidden");
	const filed = async () => {
		const { rows } = await s.db.listRows({
			databaseId: s.databaseId,
			tableId: REPORTS,
			queries: [
				Query.equal("targetType", targetType),
				Query.equal("targetId", targetId),
				Query.equal("userId", viewer.id),
				Query.select(["$id"]),
				Query.limit(1),
			],
			total: false,
		});
		return rows.length > 0;
	};
	if (await filed()) return { created: false, limited: false };
	const recent = await s.db.listRows({
		databaseId: s.databaseId,
		tableId: REPORTS,
		queries: [
			Query.equal("userId", viewer.id),
			Query.greaterThanEqual("createdAt", reportQuotaSince(s.now())),
			Query.select(["$id"]),
			Query.limit(REPORT_QUOTA.count),
		],
		total: false,
	});
	if (reportQuotaReached(recent.rows.length))
		return { created: false, limited: true };
	const at = new Date(s.now()).toISOString();
	const file = () =>
		withTransaction(s.db, async (transactionId) => {
			await s.fence(transactionId, [viewer.id, target.userId]);
			await s.db.createRow({
				databaseId: s.databaseId,
				tableId: REPORTS,
				rowId: ID.unique(),
				transactionId,
				permissions: adminACL,
				data: {
					targetType,
					targetId,
					targetUserId: target.userId,
					userId: viewer.id,
					reason,
					details: details || null,
					excerpt: target.excerpt,
					status: "PENDING",
					createdAt: at,
					updatedAt: at,
				},
			});
		});
	return retryInteraction(
		async () => {
			try {
				await file();
				return { created: true, limited: false };
			} catch (e) {
				if (isAppwrite(e, 409) && (await filed()))
					return { created: false, limited: false };
				throw e;
			}
		},
		(e) => isAppwrite(e, 409),
	);
}
export type DecisionServices = {
	checkOrigin: () => unknown;
	admin: () => Promise<{ id: string }>;
	db: Db;
	databaseId: string;
	fence: (transactionId: string, ids: string[]) => Promise<unknown>;
	purge: (assetId: string) => Promise<unknown>;
};
// The image goes when the moderator removes it, or when its sender already
// deleted the message and this was the last open report holding it.
async function settleReportedImage(
	s: DecisionServices,
	transactionId: string,
	report: Models.DefaultRow,
	remove: boolean,
) {
	const scope = { db: s.db, databaseId: s.databaseId, transactionId },
		messageId = String(report.targetId);
	const link =
		report.targetType === "MESSAGE"
			? await messageImageRow(scope, messageId)
			: null;
	if (!link) {
		if (remove) throw new AuthFailure("forbidden");
		return null;
	}
	if (!remove) {
		try {
			await s.db.getRow({
				databaseId: s.databaseId,
				tableId: "messages",
				rowId: messageId,
			});
			return null;
		} catch (e) {
			if (!isAppwrite(e, 404)) throw e;
		}
		if (await pendingReportOn(scope, messageId, report.$id)) return null;
	}
	return releaseMessageImage(scope, link);
}
export async function decideContentReportWith(
	input: Validated<ContentDecisionInput>,
	s: DecisionServices,
) {
	s.checkOrigin();
	const actor = await s.admin();
	if (!input.valid) throw new AuthFailure("invalid");
	const { reportId, operation, version } = input.data;
	const read = () =>
		s.db.getRow({
			databaseId: s.databaseId,
			tableId: REPORTS,
			rowId: reportId,
		});
	let report: Models.DefaultRow;
	try {
		report = await read();
	} catch (e) {
		if (isAppwrite(e, 404)) throw new AuthFailure("forbidden");
		throw e;
	}
	if (report.status !== "PENDING" || report.$updatedAt !== version)
		throw new AuthFailure("forbidden");
	const released = await withTransaction(s.db, async (transactionId) => {
		await s.fence(transactionId, [actor.id, String(report.userId)]);
		await s.db.updateRow({
			databaseId: s.databaseId,
			tableId: REPORTS,
			rowId: reportId,
			transactionId,
			data: {
				status: operation === "dismiss" ? "DISMISSED" : "REVIEWED",
				updatedAt: new Date().toISOString(),
			},
			permissions: adminACL,
		});
		const assetId = await settleReportedImage(
			s,
			transactionId,
			report,
			operation === "removeImage",
		);
		const current = await read();
		if (current.status !== "PENDING" || current.$updatedAt !== version)
			throw new AuthFailure("forbidden");
		return assetId;
	});
	if (released) await s.purge(released);
	return { reportId, operation };
}

async function visibleProfile(id: string) {
	const db = new TablesDB(client(configuration()));
	try {
		const row = await db.getRow({
			databaseId: appwriteDatabaseId(),
			tableId: "profiles",
			rowId: id,
			queries: [Query.select(["$id", "name", "isOnboarded"])],
		});
		if (!row.isOnboarded || !(await isAccountActive(id))) return null;
		return row;
	} catch (e) {
		if (isAppwrite(e, 401, 403, 404)) return null;
		throw e;
	}
}
async function profiles(ids: string[]) {
	const map = new Map<string, { name: string | null; image: string | null }>();
	if (!ids.length) return map;
	const db = new TablesDB(client(configuration()));
	const r = await db.listRows({
		databaseId: appwriteDatabaseId(),
		tableId: "profiles",
		queries: [
			Query.equal("$id", ids),
			Query.select(["$id", "name", "image"]),
			Query.limit(ids.length),
		],
		total: false,
	});
	for (const row of r.rows)
		map.set(row.$id, {
			name: typeof row.name === "string" ? row.name : null,
			image: typeof row.image === "string" ? row.image : null,
		});
	return map;
}
function blockServices(): BlockServices {
	return {
		checkOrigin: mutation,
		viewer: async () => (await identity()).viewer,
		db: blockDB(),
		databaseId: appwriteDatabaseId(),
		visible: async (id) => !!(await visibleProfile(id)),
		profiles,
		fence: fenceAccounts,
		now: Date.now,
	};
}
async function resolveTarget(
	type: ContentReportTarget,
	id: string,
	viewerId: string,
): Promise<ReportTargetRow> {
	if (type === "USER") {
		const p = await visibleProfile(id);
		if (!p) throw new AuthFailure("forbidden");
		return { userId: id, excerpt: reportExcerpt(p.name) };
	}
	if (type === "COMMENT") {
		const c = interactionConnection();
		let row: Models.DefaultRow;
		try {
			row = await c.reader().getRow({
				databaseId: c.databaseId,
				tableId: "comments",
				rowId: id,
				queries: [Query.select(["postId", "userId", "content"])],
			});
		} catch (e) {
			if (isAppwrite(e, 404)) throw new AuthFailure("forbidden");
			throw e;
		}
		// Only comments under a post the reporter can see.
		await visiblePost(String(row.postId));
		return { userId: String(row.userId), excerpt: reportExcerpt(row.content) };
	}
	// Messages are read with the reporter's own session: row permissions limit
	// them to participants, and only the recipient may report one.
	const { sessionClient } = await identity();
	let row: Models.DefaultRow;
	try {
		row = await new TablesDB(sessionClient).getRow({
			databaseId: appwriteDatabaseId(),
			tableId: "messages",
			rowId: id,
			queries: [Query.select(["fromUserId", "toUserId", "content"])],
		});
	} catch (e) {
		if (isAppwrite(e, 401, 403, 404)) throw new AuthFailure("forbidden");
		throw e;
	}
	if (row.toUserId !== viewerId) throw new AuthFailure("forbidden");
	return {
		userId: String(row.fromUserId),
		excerpt: reportExcerpt(row.content),
	};
}

export function setBlock(input: Validated<BlockInput>) {
	return boundary(() => setBlockWith(input, blockServices()), {
		module: "safety",
	});
}
export function listBlocks(input: Validated<BlockListInput>) {
	return boundary(() => listBlocksWith(input, blockServices()), {
		module: "safety",
	});
}
export function createContentReport(input: Validated<ContentReportInput>) {
	return boundary(
		() => {
			const c = moderationConnection(true);
			return createContentReportWith(input, {
				checkOrigin: mutation,
				viewer: async () => (await identity()).viewer,
				db: c.db,
				databaseId: c.databaseId,
				resolve: resolveTarget,
				fence: fenceAccounts,
				now: Date.now,
			});
		},
		{ module: "safety" },
	);
}
export function decideContentReport(input: Validated<ContentDecisionInput>) {
	return boundary(
		() => {
			const c = moderationConnection(true);
			return decideContentReportWith(input, {
				checkOrigin: mutation,
				admin,
				db: c.db,
				databaseId: c.databaseId,
				fence: fenceAccounts,
				purge: purgeQuietly,
			});
		},
		{ module: "safety" },
	);
}
