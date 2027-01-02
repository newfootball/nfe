import "@tanstack/react-start/server-only";
import { createHash } from "node:crypto";
import { AppwriteException, type TablesDB } from "node-appwrite";
import { z } from "zod";
import {
	AuthFailure,
	appwriteDatabaseId,
	isAppwrite,
	roleDB,
	withTransaction,
} from "./auth-context.server";
import type {
	ModerationNotificationType,
	NotificationEvent,
} from "./notification-contract";
import {
	isModerationType,
	MUTABLE_NOTIFICATION_TYPES,
	NOTIFICATION_TYPES,
} from "./notification-contract";
import { ProfileIdSchema } from "./profile-input";

const EventSchema = z.strictObject({
	version: z.literal(1),
	eventId: z.string().min(1).max(128),
	type: z.enum(NOTIFICATION_TYPES),
	actorId: z.nullable(ProfileIdSchema.shape.id),
	recipientId: ProfileIdSchema.shape.id,
	targetId: z.nullable(ProfileIdSchema.shape.id),
	entityId: ProfileIdSchema.shape.id,
	occurredAt: z.iso.datetime({ precision: 3 }),
});
export class NotificationContention extends AppwriteException {
	constructor() {
		super("Notification contention", 409, "notification_contention");
	}
}
export function notificationId(eventId: string) {
	return createHash("sha256")
		.update(`notification-v1:${eventId}`)
		.digest("hex")
		.slice(0, 36);
}
export function notificationConnection() {
	return {
		databaseId: appwriteDatabaseId(),
		db: roleDB("START_APPWRITE_NOTIFICATION_WRITER_KEY"),
	};
}
export const PREFERENCES_TABLE = "notification_preferences_v1";
// Preferences are provisioned by notification-v2. Before that, nothing is muted.
export async function mutedTypes(userId: string) {
	const c = notificationConnection();
	try {
		const row = await c.db.getRow({
			databaseId: c.databaseId,
			tableId: PREFERENCES_TABLE,
			rowId: userId,
		});
		if (row.userId !== userId) return [];
		const muted = Array.isArray(row.muted) ? row.muted : [];
		return MUTABLE_NOTIFICATION_TYPES.filter((t) => muted.includes(t));
	} catch (e) {
		if (isAppwrite(e, 404)) return [];
		throw e;
	}
}
const applied = new Set<string>();
/** Whether a schema marker exists; asked again until it does. */
export async function schemaApplied(version: string) {
	if (applied.has(version)) return true;
	const c = notificationConnection();
	try {
		await c.db.getRow({
			databaseId: c.databaseId,
			tableId: "schema_versions",
			rowId: version,
		});
		applied.add(version);
	} catch (e) {
		if (!isAppwrite(e, 404)) throw e;
	}
	return applied.has(version);
}
// Moderation types exist only once notification-v2 extended the enum. Staging
// them earlier would abort the moderation transaction, so they are skipped.
export const notificationSchemaV2 = () => schemaApplied("notification-v2");
// Internal-only seam: caller MUST pass its open business transaction. No RPC accepts events.
// The transaction is shared across keys in the same Appwrite project.
export async function stageNotification(
	transactionId: string,
	event: NotificationEvent,
) {
	const e = EventSchema.parse(event);
	if (isModerationType(e.type))
		throw new Error("Moderation events use stageModerationNotification");
	if (!e.actorId || !e.targetId)
		throw new Error("Business actor and target required");
	if (e.actorId === e.recipientId) return;
	if ((await mutedTypes(e.recipientId)).some((t) => t === e.type)) return;
	return stageEvent(transactionId, e, "business");
}
// Moderation outcomes never expose the moderator: the actor is stored as unknown.
export async function stageModerationNotification(
	transactionId: string,
	moderatorId: string,
	event: Omit<NotificationEvent, "type" | "actorId"> & {
		type: ModerationNotificationType;
	},
) {
	const e = EventSchema.parse({ ...event, actorId: null });
	if (!isModerationType(e.type) || !e.targetId)
		throw new Error("Moderation type and target required");
	if (moderatorId === e.recipientId) return;
	if (!(await notificationSchemaV2())) return;
	return stageEvent(transactionId, e, "business");
}
// Offline migration seam: caller supplies trusted typed enum/target metadata.
// Legacy localized content is never parsed to reconstruct an actor.
export function stageLegacyNotification(
	transactionId: string,
	event: NotificationEvent,
) {
	const e = EventSchema.parse(event);
	if (e.actorId !== null || !e.eventId.startsWith("legacy:"))
		throw new Error("Legacy fallback must have unknown actor");
	return stageEvent(transactionId, e, "legacy");
}
async function stageEvent(
	transactionId: string,
	e: NotificationEvent,
	source: "legacy" | "business",
) {
	const c = notificationConnection();
	const { version: _, ...data } = e;
	await c.db.createRow({
		databaseId: c.databaseId,
		tableId: "notification_outbox_v1",
		rowId: notificationId(e.eventId),
		transactionId,
		data: {
			...data,
			source,
			status: "PENDING",
			attempts: 0,
			nextAttemptAt: e.occurredAt,
		},
		permissions: [],
	});
}
export async function notificationTransaction<T>(
	db: TablesDB,
	run: (transactionId: string) => Promise<T>,
) {
	for (let attempt = 0; attempt < 4; attempt++) {
		try {
			return await withTransaction(db, run);
		} catch (e) {
			if (
				!(
					isAppwrite(e, 409) &&
					(e.type === "transaction_conflict" ||
						e.type === "account_anchor_conflict" ||
						e.type === "notification_contention")
				)
			)
				throw e;
			if (attempt === 3) throw new NotificationContention();
		}
	}
	throw new AuthFailure("unavailable");
}
