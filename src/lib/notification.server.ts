import "@tanstack/react-start/server-only";
import { type Models, Permission, Query, Role, TablesDB } from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	appwriteDatabaseId,
	boundary,
	client,
	configuration,
	identity,
	isAppwrite,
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
import { pushSettings, writePushMuted } from "./notification-push.server";
import {
	mutedTypes,
	notificationConnection,
	notificationSchemaV2,
	notificationTransaction,
	PREFERENCES_TABLE,
} from "./notification-staging.server";
import type { Validated } from "./profile-input";

const absent = (e: unknown) => isAppwrite(e, 401, 403, 404);
const databaseId = appwriteDatabaseId;
type Rows = Map<string, Models.DefaultRow>;
async function rowsById(
	db: TablesDB,
	tableId: string,
	ids: string[],
	queries: string[] = [],
) {
	const unique = [...new Set(ids)],
		rows: Rows = new Map();
	if (!unique.length) return rows;
	try {
		const result = await db.listRows({
			databaseId: databaseId(),
			tableId,
			queries: [
				Query.equal("$id", unique),
				Query.limit(unique.length),
				...queries,
			],
			total: false,
		});
		for (const row of result.rows) rows.set(row.$id, row);
	} catch (e) {
		if (!absent(e)) throw e;
	}
	return rows;
}
const ids = (rows: Models.DefaultRow[], field: string) =>
	rows.flatMap((row) => (row[field] ? [String(row[field])] : []));
const PUBLIC_POST_TYPES = new Set([
	"LIKE",
	"COMMENT",
	"POST_RESTORED",
	"REPORT_REVIEWED",
]);
const PROFILE_TYPES = new Set(["FOLLOW", "PLAYER_MATCH"]);
type Related = {
	profiles: Rows;
	posts: Rows;
	rejected: Rows;
	messages: Rows;
};
function targetAvailable(
	row: Models.DefaultRow,
	actor: Models.DefaultRow | undefined,
	viewerId: string,
	related: Related,
) {
	if (!row.targetId) return false;
	const target = String(row.targetId);
	if (PROFILE_TYPES.has(String(row.type)))
		return !!related.profiles.get(target)?.isOnboarded;
	if (row.type === "POST_REJECTED") {
		const post = related.rejected.get(target);
		return post?.userId === viewerId && post.status === "REJECTED";
	}
	if (PUBLIC_POST_TYPES.has(String(row.type))) {
		const post = related.posts.get(target);
		return (
			post?.status === "PUBLISHED" &&
			!!related.profiles.get(String(post.userId))?.isOnboarded
		);
	}
	if (row.type !== "MESSAGE" || !actor?.isOnboarded) return false;
	const message = related.messages.get(String(row.entityId));
	return (
		!!message &&
		message.toUserId === viewerId &&
		message.toUserId === row.recipientId &&
		message.fromUserId === row.actorId &&
		message.fromUserId === row.targetId
	);
}
export async function presentNotifications(
	rows: Models.DefaultRow[],
	db: TablesDB,
	viewerId: string,
	publicDb = new TablesDB(client(configuration())),
): Promise<Notification[]> {
	const of = (match: (type: string) => boolean) =>
		rows.filter((row) => match(String(row.type)));
	const [profiles, posts, rejected, messages] = await Promise.all([
		rowsById(publicDb, "profiles", [
			...ids(rows, "actorId"),
			...ids(
				of((t) => PROFILE_TYPES.has(t)),
				"targetId",
			),
		]),
		rowsById(
			publicDb,
			"posts",
			ids(
				of((t) => PUBLIC_POST_TYPES.has(t)),
				"targetId",
			),
		),
		// Session ACL: the author keeps read access to a rejected post.
		rowsById(
			db,
			"posts",
			ids(
				of((t) => t === "POST_REJECTED"),
				"targetId",
			),
			[Query.select(["$id", "userId", "status"])],
		),
		// Session ACL and explicit membership check; never use a privileged message read.
		rowsById(
			db,
			"messages",
			ids(
				of((t) => t === "MESSAGE").filter((row) => row.targetId),
				"entityId",
			),
		),
	]);
	const authorIds = [...posts.values()]
		.filter((post) => post.status === "PUBLISHED")
		.map((post) => String(post.userId))
		.filter((id) => !profiles.has(id));
	for (const [id, row] of await rowsById(publicDb, "profiles", authorIds))
		profiles.set(id, row);
	const related = { profiles, posts, rejected, messages };
	return rows.map((row) => {
		const actor = row.actorId ? profiles.get(String(row.actorId)) : undefined;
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
				available: targetAvailable(row, actor, viewerId, related),
			},
			metadata: { entityId: String(row.entityId), source: row.source },
			createdAt: new Date(String(row.occurredAt)).toISOString(),
			readAt: row.readAt ? new Date(String(row.readAt)).toISOString() : null,
		};
	});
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
			notifications: await presentNotifications(
				r.rows.slice(0, 20),
				db,
				viewer.id,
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
				if (!isAppwrite(e, 404)) throw e;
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
			push: await pushSettings(viewer.id),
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
			{ muted, pushMuted } = input.data,
			push = pushMuted && (await pushSettings(viewer.id));
		if (pushMuted && !push?.available) throw new AuthFailure("unavailable");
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
			if (pushMuted) await writePushMuted(transactionId, viewer.id, pushMuted);
		});
		return {
			viewerId: viewer.id,
			muted: await mutedTypes(viewer.id),
			available: true,
			push: await pushSettings(viewer.id),
		};
	});
}
