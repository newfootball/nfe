import "@tanstack/react-start/server-only";
import { createHash, randomUUID } from "node:crypto";
import {
	AppwriteException,
	type Models,
	Permission,
	Query,
	Role,
	TablesDB,
} from "node-appwrite";
import { z } from "zod";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import { AuthFailure, client, configuration } from "./auth-context.server";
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
// Capped exponential backoff with jitter: failures 1..11 wait 2 s doubling up to
// 5 min, so retries span about 23 min (at least 18 min) before FAILED.
export const OUTBOX_ATTEMPTS = 12;
export const OUTBOX_BASE_DELAY_MS = 2_000;
export const OUTBOX_MAX_DELAY_MS = 300_000;
export function outboxRetryDelayMs(attempts: number, random = Math.random) {
	const capped = Math.min(
		OUTBOX_MAX_DELAY_MS,
		OUTBOX_BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1),
	);
	return Math.round(capped * (0.8 + 0.4 * random()));
}
class NotificationContention extends AppwriteException {
	constructor() {
		super("Notification contention", 409, "notification_contention");
	}
}
// Internal operator/test-runner callbacks only; no RPC or environment switch.
export type NotificationDeliveryHooks = {
	afterClaim?: (row: Models.DefaultRow) => Promise<void>;
	afterFence?: (row: Models.DefaultRow, transactionId: string) => Promise<void>;
	beforeAck?: (row: Models.DefaultRow, transactionId: string) => Promise<void>;
};
export function notificationId(eventId: string) {
	return createHash("sha256")
		.update(`notification-v1:${eventId}`)
		.digest("hex")
		.slice(0, 36);
}
export function notificationConnection() {
	const c = configuration(),
		databaseId = process.env.START_APPWRITE_DATABASE,
		key = process.env.START_APPWRITE_NOTIFICATION_WRITER_KEY;
	if (!databaseId || !key || key === c.key)
		throw new AuthFailure("unavailable");
	return { databaseId, db: new TablesDB(client(c).setKey(key)) };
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
		if (e instanceof AppwriteException && e.code === 404) return [];
		throw e;
	}
}
let schemaV2 = false;
// Moderation types exist only once notification-v2 extended the enum. Staging
// them earlier would abort the moderation transaction, so they are skipped.
export async function notificationSchemaV2() {
	if (schemaV2) return true;
	const c = notificationConnection();
	try {
		await c.db.getRow({
			databaseId: c.databaseId,
			tableId: "schema_versions",
			rowId: "notification-v2",
		});
		schemaV2 = true;
	} catch (e) {
		if (!(e instanceof AppwriteException && e.code === 404)) throw e;
	}
	return schemaV2;
}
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
		const tx = await db.createTransaction({ ttl: 60 });
		try {
			const result = await run(tx.$id);
			await db.updateTransaction({ transactionId: tx.$id, commit: true });
			return result;
		} catch (e) {
			try {
				await db.updateTransaction({ transactionId: tx.$id, rollback: true });
			} catch {}
			if (
				!(
					e instanceof AppwriteException &&
					e.code === 409 &&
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
const isMissing = (e: unknown) =>
	e instanceof AppwriteException && e.code === 404;
async function optionalRow(
	db: TablesDB,
	ref: { databaseId: string; tableId: string; rowId: string },
) {
	try {
		return await db.getRow(ref);
	} catch (e) {
		if (!isMissing(e)) throw e;
		return null;
	}
}
// Update+fresh revision check+commit form the optimistic claim fence. Concurrent
// claimers/ack/recovery conflict on the same row; an expired worker cannot commit.
async function fenced<T>(
	row: Models.DefaultRow,
	run: (tx: string) => Promise<T>,
	afterFence?: (row: Models.DefaultRow, transactionId: string) => Promise<void>,
) {
	const c = notificationConnection(),
		ref = {
			databaseId: c.databaseId,
			tableId: "notification_outbox_v1",
			rowId: row.$id,
		};
	return notificationTransaction(c.db, async (tx) => {
		await c.db.updateRow({
			...ref,
			transactionId: tx,
			data: { status: row.status },
		});
		const current = await c.db.getRow(ref);
		if (current.$updatedAt !== row.$updatedAt || current.claim !== row.claim)
			throw new NotificationContention();
		await afterFence?.(row, tx);
		return run(tx);
	});
}
async function claim(row: Models.DefaultRow) {
	const now = Date.now();
	if (
		row.status !== "PENDING" ||
		Date.parse(String(row.nextAttemptAt)) > now ||
		(row.leaseUntil && Date.parse(String(row.leaseUntil)) > now)
	)
		return null;
	const c = notificationConnection(),
		token = randomUUID(),
		attempts = Number(row.attempts) + (row.claim ? 1 : 0);
	await fenced(row, (tx) =>
		c.db.updateRow({
			databaseId: c.databaseId,
			tableId: "notification_outbox_v1",
			rowId: row.$id,
			transactionId: tx,
			data: {
				claim: attempts >= OUTBOX_ATTEMPTS ? null : token,
				attempts,
				leaseUntil:
					attempts >= OUTBOX_ATTEMPTS
						? null
						: new Date(now + 60000).toISOString(),
				status: attempts >= OUTBOX_ATTEMPTS ? "FAILED" : "PENDING",
			},
		}),
	);
	if (attempts >= OUTBOX_ATTEMPTS) return null;
	const claimed = await c.db.getRow({
		databaseId: c.databaseId,
		tableId: "notification_outbox_v1",
		rowId: row.$id,
	});
	return claimed.claim === token ? claimed : null;
}
export async function deliverClaim(
	row: Models.DefaultRow,
	hooks: NotificationDeliveryHooks = {},
) {
	const c = notificationConnection(),
		ref = {
			databaseId: c.databaseId,
			tableId: "notifications_v1",
			rowId: row.$id,
		};
	if (!row.claim || Date.parse(String(row.leaseUntil)) <= Date.now())
		throw new NotificationContention();
	await fenced(
		row,
		async (transactionId) => {
			await fenceAccounts(transactionId, [
				String(row.recipientId),
				...(row.actorId ? [String(row.actorId)] : []),
			]);
			const existing = await optionalRow(c.db, ref);
			if (
				existing &&
				(existing.eventId !== row.eventId ||
					existing.recipientId !== row.recipientId)
			)
				throw new Error("Notification identity conflict");
			// Never update an existing notification: readAt survives create-before-ack replay.
			if (!existing)
				await c.db.createRow({
					...ref,
					transactionId,
					data: {
						eventId: row.eventId,
						type: row.type,
						actorId: row.actorId ?? null,
						recipientId: row.recipientId,
						targetId: row.targetId,
						entityId: row.entityId,
						occurredAt: row.occurredAt,
						source: row.source,
					},
					permissions: [Permission.read(Role.user(String(row.recipientId)))],
				});
			await hooks.beforeAck?.(row, transactionId);
			if (Date.parse(String(row.leaseUntil)) <= Date.now())
				throw new NotificationContention();
			await c.db.updateRow({
				databaseId: c.databaseId,
				tableId: "notification_outbox_v1",
				rowId: row.$id,
				transactionId,
				data: {
					status: "DELIVERED",
					deliveredAt: new Date().toISOString(),
					leaseUntil: null,
					claim: null,
				},
			});
		},
		hooks.afterFence,
	);
}
// Explicit operator runner only, bounded both per invocation and per event. No scheduler.
export async function consumeNotifications(
	limit = 20,
	hooks: NotificationDeliveryHooks = {},
) {
	if (!Number.isInteger(limit) || limit < 1 || limit > 20)
		throw new Error("Invalid delivery bound");
	const c = notificationConnection(),
		now = new Date().toISOString();
	const rows = await c.db.listRows({
		databaseId: c.databaseId,
		tableId: "notification_outbox_v1",
		queries: [
			Query.equal("status", "PENDING"),
			Query.lessThanEqual("nextAttemptAt", now),
			Query.or([
				Query.isNull("leaseUntil"),
				Query.lessThanEqual("leaseUntil", now),
			]),
			Query.orderAsc("nextAttemptAt"),
			Query.limit(limit),
		],
		total: false,
	});
	let delivered = 0,
		failed = 0;
	for (const row of rows.rows) {
		let owned: Models.DefaultRow | null = null;
		try {
			owned = await claim(row);
			if (!owned) continue;
			await hooks.afterClaim?.(owned);
			await deliverClaim(owned, hooks);
			delivered++;
		} catch (error) {
			const contention = error instanceof NotificationContention;
			if (!contention) failed++;
			if (owned) {
				const claimed = owned;
				const attempts = Number(claimed.attempts) + (contention ? 0 : 1);
				try {
					await fenced(owned, (tx) =>
						c.db.updateRow({
							databaseId: c.databaseId,
							tableId: "notification_outbox_v1",
							rowId: claimed.$id,
							transactionId: tx,
							data: {
								status: attempts >= OUTBOX_ATTEMPTS ? "FAILED" : "PENDING",
								attempts,
								nextAttemptAt: new Date(
									Date.now() + (contention ? 0 : outboxRetryDelayMs(attempts)),
								).toISOString(),
								claim: null,
								leaseUntil: null,
							},
						}),
					);
				} catch {
					/* A newer claim owns recovery; never overwrite it. */
				}
			}
		}
	}
	return { examined: rows.rows.length, delivered, failed };
}
// Gauges for telemetry: Appwrite may cap large totals, which still alerts.
export async function notificationOutboxCounts() {
	const c = notificationConnection();
	const count = async (status: "PENDING" | "FAILED") =>
		(
			await c.db.listRows({
				databaseId: c.databaseId,
				tableId: "notification_outbox_v1",
				queries: [
					Query.equal("status", status),
					Query.select(["$id"]),
					Query.limit(1),
				],
			})
		).total;
	const [pending, failed] = await Promise.all([
		count("PENDING"),
		count("FAILED"),
	]);
	return { pending, failed };
}
export async function recoverNotification(outboxId: string, reason: string) {
	if (!reason.trim() || reason.length > 255)
		throw new Error("Recovery reason required");
	const c = notificationConnection(),
		row = await c.db.getRow({
			databaseId: c.databaseId,
			tableId: "notification_outbox_v1",
			rowId: outboxId,
		});
	if (row.status !== "FAILED")
		throw new Error("Only failed events may be recovered");
	await fenced(row, async (transactionId) => {
		await fenceAccounts(transactionId, [
			String(row.recipientId),
			...(row.actorId ? [String(row.actorId)] : []),
		]);
		await c.db.createRow({
			databaseId: c.databaseId,
			tableId: "notification_recovery_v1",
			rowId: randomUUID(),
			transactionId,
			data: {
				outboxId,
				reason,
				recoveredAt: new Date().toISOString(),
				priorAttempts: row.attempts,
			},
			permissions: [],
		});
		await c.db.updateRow({
			databaseId: c.databaseId,
			tableId: "notification_outbox_v1",
			rowId: outboxId,
			transactionId,
			data: {
				status: "PENDING",
				attempts: 0,
				nextAttemptAt: new Date().toISOString(),
				claim: null,
				leaseUntil: null,
			},
		});
	});
}
