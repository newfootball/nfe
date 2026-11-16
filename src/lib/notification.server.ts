import "@tanstack/react-start/server-only";
import {
	AppwriteException,
	type Models,
	Permission,
	Query,
	Role,
	TablesDB,
} from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	boundary,
	client,
	configuration,
	identity,
	mutation,
} from "./auth-context.server";
import {
	interactionCursor,
	parseInteractionCursor,
} from "./interactions-input";
import type {
	Notification,
	NotificationPage,
	NotificationPreferences,
} from "./notification-contract";
import type {
	NotificationDeleteInput,
	NotificationMarkInput,
	NotificationPageInput,
	NotificationPreferencesInput,
	NotificationViewerInput,
} from "./notification-input";
import {
	mutedTypes,
	notificationConnection,
	notificationSchemaV2,
	notificationTransaction,
	PREFERENCES_TABLE,
} from "./notification-outbox.server";
import type { Validated } from "./profile-input";

const absent = (e: unknown) =>
	e instanceof AppwriteException && [401, 403, 404].includes(e.code);
function databaseId() {
	const id = process.env.START_APPWRITE_DATABASE;
	if (!id) throw new AuthFailure("unavailable");
	return id;
}
async function publicRow(tableId: string, id: string) {
	try {
		return await new TablesDB(client(configuration())).getRow({
			databaseId: databaseId(),
			tableId,
			rowId: id,
		});
	} catch (e) {
		if (!absent(e)) throw e;
		return null;
	}
}
async function presentation(
	row: Models.DefaultRow,
	db: TablesDB,
	viewerId: string,
): Promise<Notification> {
	const actor = row.actorId
		? await publicRow("profiles", String(row.actorId))
		: null;
	let available = false;
	if (row.targetId && row.type === "FOLLOW") {
		const target = await publicRow("profiles", String(row.targetId));
		available = !!target?.isOnboarded;
	} else if (row.targetId && row.type === "POST_REJECTED") {
		try {
			// Session ACL: the author keeps read access to a rejected post.
			const post = await db.getRow({
				databaseId: databaseId(),
				tableId: "posts",
				rowId: String(row.targetId),
				queries: [Query.select(["userId", "status"])],
			});
			available = post.userId === viewerId && post.status === "REJECTED";
		} catch (e) {
			if (!absent(e)) throw e;
		}
	} else if (
		row.targetId &&
		(row.type === "LIKE" ||
			row.type === "COMMENT" ||
			row.type === "POST_RESTORED" ||
			row.type === "REPORT_REVIEWED")
	) {
		const post = await publicRow("posts", String(row.targetId));
		if (post?.status === "PUBLISHED") {
			const author = await publicRow("profiles", String(post.userId));
			available = !!author?.isOnboarded;
		}
	} else if (row.targetId && row.type === "MESSAGE" && actor?.isOnboarded) {
		try {
			// Session ACL and explicit membership check; never use a privileged message read.
			const message = await db.getRow({
				databaseId: databaseId(),
				tableId: "messages",
				rowId: String(row.entityId),
			});
			available =
				message.toUserId === viewerId &&
				message.toUserId === row.recipientId &&
				message.fromUserId === row.actorId &&
				message.fromUserId === row.targetId;
		} catch (e) {
			if (!absent(e)) throw e;
		}
	}
	return {
		id: row.$id,
		type: row.type,
		actor: {
			id: actor?.isOnboarded ? String(row.actorId) : null,
			name:
				actor?.isOnboarded && typeof actor.name === "string"
					? actor.name
					: null,
			image:
				actor?.isOnboarded && typeof actor.image === "string"
					? actor.image
					: null,
		},
		target: {
			id: typeof row.targetId === "string" ? row.targetId : null,
			available,
		},
		metadata: { entityId: String(row.entityId), source: row.source },
		createdAt: new Date(String(row.occurredAt)).toISOString(),
		readAt: row.readAt ? new Date(String(row.readAt)).toISOString() : null,
	};
}
export function readNotifications(input: Validated<NotificationPageInput>) {
	return boundary(async (): Promise<NotificationPage> => {
		const { viewer, sessionClient } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		if (input.data.viewerId !== viewer.id) throw new AuthFailure("forbidden");
		const db = new TablesDB(sessionClient),
			scope = `notifications:${viewer.id}`;
		let pivot: ReturnType<typeof parseInteractionCursor>;
		try {
			pivot = parseInteractionCursor(scope, input.data.cursor ?? null);
		} catch {
			throw new AuthFailure("invalid");
		}
		const queries = [
			Query.equal("recipientId", viewer.id),
			Query.orderDesc("occurredAt"),
			Query.orderDesc("$id"),
			Query.limit(21),
		];
		if (pivot)
			queries.push(
				Query.or([
					Query.lessThan("occurredAt", pivot.time),
					Query.and([
						Query.equal("occurredAt", pivot.time),
						Query.lessThan("$id", pivot.id),
					]),
				]),
			);
		const [r, count] = await Promise.all([
			db.listRows({
				databaseId: databaseId(),
				tableId: "notifications_v1",
				queries,
				total: false,
			}),
			db.listRows({
				databaseId: databaseId(),
				tableId: "notifications_v1",
				queries: [
					Query.equal("recipientId", viewer.id),
					Query.isNull("readAt"),
					Query.limit(1),
					Query.select(["$id"]),
				],
				total: true,
			}),
		]);
		if (r.rows.some((row) => row.recipientId !== viewer.id))
			throw new AuthFailure("forbidden");
		const last = r.rows[19];
		return {
			viewerId: viewer.id,
			notifications: await Promise.all(
				r.rows.slice(0, 20).map((row) => presentation(row, db, viewer.id)),
			),
			unread: count.total,
			nextCursor:
				r.rows.length > 20 && last
					? interactionCursor(scope, String(last.occurredAt), last.$id)
					: null,
		};
	});
}
export function markNotifications(input: Validated<NotificationMarkInput>) {
	return boundary(async () => {
		mutation();
		const { viewer, sessionClient } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		if (input.data.viewerId !== viewer.id) throw new AuthFailure("forbidden");
		const db = new TablesDB(sessionClient),
			c = notificationConnection();
		const queries = [
			Query.equal("recipientId", viewer.id),
			Query.isNull("readAt"),
			Query.limit(20),
			Query.orderAsc("$id"),
		];
		if (input.data.mode === "one")
			queries.push(Query.equal("$id", input.data.id));
		const rows = await db.listRows({
			databaseId: c.databaseId,
			tableId: "notifications_v1",
			queries,
			total: false,
		});
		for (const row of rows.rows) {
			if (row.recipientId !== viewer.id) throw new AuthFailure("forbidden");
			// ACL intentionally grants recipient read only: direct SDK cannot forge type/actor/recipient.
			await c.db.updateRow({
				databaseId: c.databaseId,
				tableId: "notifications_v1",
				rowId: row.$id,
				data: { readAt: new Date().toISOString() },
			});
		}
		return {
			viewerId: viewer.id,
			marked: rows.rows.length,
			more: input.data.mode === "all" && rows.rows.length === 20,
		};
	});
}

async function owned(input: Validated<{ viewerId: string }>, write: boolean) {
	if (write) mutation();
	const { viewer, sessionClient } = await identity();
	if (!input.valid) throw new AuthFailure("invalid");
	if (input.data.viewerId !== viewer.id) throw new AuthFailure("forbidden");
	return { viewer, db: new TablesDB(sessionClient) };
}
export function readUnreadCount(input: Validated<NotificationViewerInput>) {
	return boundary(async () => {
		const { viewer, db } = await owned(input, false);
		const r = await db.listRows({
			databaseId: databaseId(),
			tableId: "notifications_v1",
			queries: [
				Query.equal("recipientId", viewer.id),
				Query.isNull("readAt"),
				Query.limit(1),
				Query.select(["$id"]),
			],
			total: true,
		});
		return { viewerId: viewer.id, unread: r.total };
	});
}
export function deleteNotifications(input: Validated<NotificationDeleteInput>) {
	return boundary(async () => {
		const { viewer, db } = await owned(input, true);
		if (!input.valid) throw new AuthFailure("invalid");
		const c = notificationConnection();
		const queries = [
			Query.equal("recipientId", viewer.id),
			Query.limit(20),
			Query.orderAsc("$id"),
		];
		if (input.data.mode === "one")
			queries.push(Query.equal("$id", input.data.id));
		else queries.push(Query.isNotNull("readAt"));
		// Session read proves ownership; the writer key only removes what the reader sees.
		const rows = await db.listRows({
			databaseId: c.databaseId,
			tableId: "notifications_v1",
			queries,
			total: false,
		});
		for (const row of rows.rows) {
			if (row.recipientId !== viewer.id) throw new AuthFailure("forbidden");
			try {
				await c.db.deleteRow({
					databaseId: c.databaseId,
					tableId: "notifications_v1",
					rowId: row.$id,
				});
			} catch (e) {
				if (!(e instanceof AppwriteException && e.code === 404)) throw e;
			}
		}
		return {
			viewerId: viewer.id,
			deleted: rows.rows.length,
			more: input.data.mode === "read" && rows.rows.length === 20,
		};
	});
}
export function readNotificationPreferences(
	input: Validated<NotificationViewerInput>,
) {
	return boundary(async (): Promise<NotificationPreferences> => {
		const { viewer } = await owned(input, false);
		return {
			viewerId: viewer.id,
			muted: await mutedTypes(viewer.id),
			available: await notificationSchemaV2(),
		};
	});
}
export function writeNotificationPreferences(
	input: Validated<NotificationPreferencesInput>,
) {
	return boundary(async (): Promise<NotificationPreferences> => {
		const { viewer } = await owned(input, true);
		if (!input.valid) throw new AuthFailure("invalid");
		if (!(await notificationSchemaV2())) throw new AuthFailure("unavailable");
		const c = notificationConnection(),
			muted = input.data.muted;
		await notificationTransaction(c.db, async (transactionId) => {
			await fenceAccounts(transactionId, [viewer.id]);
			await c.db.upsertRow({
				databaseId: c.databaseId,
				tableId: PREFERENCES_TABLE,
				rowId: viewer.id,
				transactionId,
				data: {
					userId: viewer.id,
					muted,
					updatedAt: new Date().toISOString(),
				},
				permissions: [Permission.read(Role.user(viewer.id))],
			});
		});
		return {
			viewerId: viewer.id,
			muted: await mutedTypes(viewer.id),
			available: true,
		};
	});
}
