import "@tanstack/react-start/server-only";
import { type Models, Query, type TablesDB, Users } from "node-appwrite";
import { eraseAccountExports } from "./account-export.server";
import {
	AuthFailure,
	client,
	configuration,
	isAppwrite,
	withTransaction,
} from "./auth-context.server";
import { discardImageAsset } from "./message-image-store.server";

export const operations = "account_lifecycle_operations",
	anchors = "account_lifecycle_anchors",
	staleUploadMs = 10 * 60_000;
const batch = 20;
export class AccountLeaseContention extends Error {}
export type Progress = { operationId: string; phase: string; done: boolean };
export function failAt(point: string) {
	const project = process.env.START_ACCOUNT_DELETION_SYNTHETIC_PROJECT;
	const endpoint = process.env.START_APPWRITE_ENDPOINT ?? "";
	if (
		!project ||
		project !== process.env.START_APPWRITE_PROJECT ||
		!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(endpoint)
	)
		return;
	if (process.env.START_ACCOUNT_DELETION_FAILURE_POINT === `crash:${point}`)
		process.exit(86);
	if (process.env.START_ACCOUNT_DELETION_FAILURE_POINT === point)
		throw new Error("Synthetic account lifecycle interruption");
}
export const dto = (op: Models.DefaultRow): Progress => ({
	operationId: op.$id,
	phase: String(op.phase),
	done: op.phase === "DONE",
});
export const ref = (
	databaseId: string,
	tableId: string,
	rowId: string,
	transactionId?: string,
) => ({ databaseId, tableId, rowId, transactionId });
export const missing = (e: unknown) => isAppwrite(e, 404);
export async function optional(
	db: TablesDB,
	databaseId: string,
	tableId: string,
	rowId: string,
) {
	try {
		return await db.getRow<Models.DefaultRow>(ref(databaseId, tableId, rowId));
	} catch (e) {
		if (missing(e)) return null;
		throw e;
	}
}
export async function rows(
	db: TablesDB,
	databaseId: string,
	tableId: string,
	field: string,
	value: string,
) {
	return (
		await db.listRows({
			databaseId,
			tableId,
			queries: [Query.equal(field, value), Query.limit(batch)],
			total: false,
		})
	).rows;
}
export function users() {
	const config = configuration(),
		key = process.env.START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY;
	if (!key) throw new AuthFailure("unavailable");
	return new Users(client(config).setKey(key));
}
export async function revoke(ownerId: string) {
	const u = users();
	try {
		await u.updateStatus({ userId: ownerId, status: false });
		await u.deleteSessions({ userId: ownerId });
	} catch (e) {
		if (!missing(e)) throw e;
	}
}
export async function claim(
	db: TablesDB,
	databaseId: string,
	operationId: string,
	token: string,
) {
	return withTransaction(db, async (tx) => {
		await db.updateRow({
			...ref(databaseId, operations, operationId, tx),
			data: { updatedAt: new Date().toISOString() },
		});
		const live = await db.getRow<Models.DefaultRow>(
			ref(databaseId, operations, operationId),
		);
		if (live.phase === "DONE") return live;
		if (live.leaseUntil && Date.parse(live.leaseUntil) > Date.now())
			throw new AccountLeaseContention();
		return db.updateRow<Models.DefaultRow>({
			...ref(databaseId, operations, operationId, tx),
			data: { token, leaseUntil: new Date(Date.now() + 120_000).toISOString() },
		});
	});
}
export async function assertLease(
	db: TablesDB,
	databaseId: string,
	operationId: string,
	token: string,
) {
	const live = await db.getRow<Models.DefaultRow>(
		ref(databaseId, operations, operationId),
	);
	if (
		live.token !== token ||
		!live.leaseUntil ||
		Date.parse(live.leaseUntil) <= Date.now()
	)
		throw new AuthFailure("unavailable");
}
export async function checkpoint(
	db: TablesDB,
	databaseId: string,
	op: Models.DefaultRow,
	token: string,
	data: Record<string, unknown>,
	apply?: (tx: string) => Promise<void>,
) {
	if (data.phase === "BLOCKED")
		console.error(
			JSON.stringify({
				accountDeletion: {
					event: "blocked",
					operationId: op.$id,
					phase: data.blockedPhase,
				},
			}),
		);
	return withTransaction(db, async (tx) => {
		const updated = await db.updateRow<Models.DefaultRow>({
			...ref(databaseId, operations, op.$id, tx),
			data: {
				...data,
				token: null,
				leaseUntil: null,
				updatedAt: new Date().toISOString(),
			},
		});
		await assertLease(db, databaseId, op.$id, token);
		if (apply) await apply(tx);
		return updated;
	});
}
export const cleanup = [
	["messages", "fromUserId"],
	["messages", "toUserId"],
	["message_conversations", "participantA"],
	["message_conversations", "participantB"],
	["message_limits", "senderId"],
	["follows", "followerId"],
	["follows", "followingId"],
	["likes", "userId"],
	["favorites", "userId"],
	["comments", "userId"],
	["signals", "userId"],
	["notifications", "userId"],
	["notifications_v1", "actorId"],
	["notifications_v1", "recipientId"],
	["notification_outbox_v1", "actorId"],
	["notification_outbox_v1", "recipientId"],
	// Appended last: operations already past this index stay valid.
	["oauth_identities", "userId"],
	["oauth_identity_events", "userId"],
	["notification_preferences_v1", "userId"],
	["account_data_exports", "ownerId"],
	["notification_push_preferences_v1", "userId"],
	["push_subscriptions_v1", "userId"],
	["scout_shortlists", "scoutId"],
	["scout_shortlists", "playerId"],
	["scout_searches", "scoutId"],
	["blocks", "blockerId"],
	["blocks", "blockedId"],
	["content_reports", "targetUserId"],
	["content_reports", "userId"],
	["message_clears", "ownerId"],
	["message_clears", "peerId"],
	["message_images", "fromUserId"],
	["message_images", "toUserId"],
] as const;
export const optionalTables = new Set<string>([
	"oauth_identities",
	"oauth_identity_events",
	"notification_preferences_v1",
	"account_data_exports",
	"notification_push_preferences_v1",
	"push_subscriptions_v1",
	"scout_shortlists",
	"scout_searches",
	"blocks",
	"content_reports",
	"message_clears",
	"message_images",
]);
// Reports the account filed about others stay in the moderation queue with the
// reporter identity removed; reports about the account go with its content.
const anonymized = (table: string, field: string) =>
	table === "content_reports" && field === "userId";
// The Google identity, notification-v2/v3, data export, scouting-v2, safety,
// message-clears and message-images schemas are provisioned on their own. Where
// one was never applied there is nothing to erase, and deletion must still
// complete.
async function stageRows(
	db: TablesDB,
	databaseId: string,
	table: (typeof cleanup)[number][0],
	field: string,
	ownerId: string,
) {
	try {
		return await rows(db, databaseId, table, field, ownerId);
	} catch (e) {
		if (
			optionalTables.has(table) &&
			isAppwrite(e, 404) &&
			(e.type === "table_not_found" || e.type === "collection_not_found")
		)
			return [];
		throw e;
	}
}
export async function eraseBatch(
	db: TablesDB,
	databaseId: string,
	op: Models.DefaultRow,
	token: string,
	ownerId: string,
) {
	const stage = cleanup[Number(op.step)];
	if (!stage)
		return checkpoint(db, databaseId, op, token, { phase: "POSTS", step: 0 });
	const [table, field] = stage,
		all = await stageRows(db, databaseId, table, field, ownerId),
		found = table === "notification_outbox_v1" ? all.slice(0, 1) : all;
	// Export files are erased before their rows, so no download link survives.
	if (table === "account_data_exports" && !(await eraseAccountExports(found)))
		return checkpoint(db, databaseId, op, token, {});
	if (table === "notification_outbox_v1" && found[0]) {
		const children = await rows(
			db,
			databaseId,
			"notification_recovery_v1",
			"outboxId",
			found[0].$id,
		);
		if (children.length)
			return checkpoint(db, databaseId, op, token, {}, async (tx) => {
				for (const child of children)
					await db.deleteRow(
						ref(databaseId, "notification_recovery_v1", child.$id, tx),
					);
			});
	}
	return checkpoint(
		db,
		databaseId,
		op,
		token,
		{
			step:
				table === "notification_outbox_v1"
					? found.length === 0
						? Number(op.step) + 1
						: op.step
					: found.length < batch
						? Number(op.step) + 1
						: op.step,
		},
		async (tx) => {
			for (const item of found) {
				if (
					table === "notification_outbox_v1" &&
					(
						await rows(
							db,
							databaseId,
							"notification_recovery_v1",
							"outboxId",
							item.$id,
						)
					).length
				)
					throw new AuthFailure("unavailable");
				// The peer's own file goes too: the message that showed it is gone.
				if (table === "message_images")
					await discardImageAsset(
						{ db, databaseId, transactionId: tx },
						String(item.assetId),
					);
				if (anonymized(table, field))
					await db.updateRow({
						...ref(databaseId, table, item.$id, tx),
						data: { userId: null },
					});
				else await db.deleteRow(ref(databaseId, table, item.$id, tx));
			}
		},
	);
}
export async function erasePosts(
	db: TablesDB,
	databaseId: string,
	op: Models.DefaultRow,
	token: string,
	ownerId: string,
) {
	const post = (await rows(db, databaseId, "posts", "userId", ownerId))[0];
	if (!post)
		return checkpoint(db, databaseId, op, token, { phase: "ASSETS", step: 0 });
	const lock = await optional(db, databaseId, "post_lifecycle_locks", post.$id);
	if (lock) {
		const journal = await optional(
			db,
			databaseId,
			"post_lifecycle_operations",
			String(lock.operationId),
		);
		if (
			lock.ownerId !== ownerId ||
			!journal ||
			journal.ownerId !== ownerId ||
			journal.postId !== post.$id
		)
			return checkpoint(db, databaseId, op, token, {
				phase: "BLOCKED",
				blockedPhase: "POSTS",
			});
		if (
			journal.leaseUntil &&
			Date.parse(String(journal.leaseUntil)) > Date.now()
		)
			return checkpoint(db, databaseId, op, token, {});
	}
	for (const table of ["likes", "favorites", "comments", "signals", "media"]) {
		const found = await rows(db, databaseId, table, "postId", post.$id);
		if (table === "media") {
			for (const media of found) {
				const asset = await optional(db, databaseId, "media_assets", media.$id);
				if (
					!asset ||
					asset.ownerId !== ownerId ||
					media.ownerId !== ownerId ||
					asset.bucket !== media.bucket ||
					asset.objectKey !== media.objectKey
				)
					return checkpoint(db, databaseId, op, token, {
						phase: "BLOCKED",
						blockedPhase: String(op.phase),
					});
			}
		}
		if (found.length)
			return checkpoint(db, databaseId, op, token, {}, async (tx) => {
				for (const item of found)
					await db.deleteRow(ref(databaseId, table, item.$id, tx));
			});
	}
	return checkpoint(db, databaseId, op, token, {}, async (tx) => {
		for (const table of ["post_private"])
			if (await optional(db, databaseId, table, post.$id))
				await db.deleteRow(ref(databaseId, table, post.$id, tx));
		await db.deleteRow(ref(databaseId, "posts", post.$id, tx));
	});
}
