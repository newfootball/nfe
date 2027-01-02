import "@tanstack/react-start/server-only";
import { randomUUID } from "node:crypto";
import {
	type Models,
	Permission,
	Query,
	Role,
	type TablesDB,
} from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import { isAppwrite } from "./auth-context.server";
import { pushDelivered } from "./notification-push.server";
import {
	NotificationContention,
	notificationConnection,
	notificationTransaction,
} from "./notification-staging.server";
import { playerMatchDeliverable } from "./saved-search-alerts.server";

// Capped exponential backoff with jitter: failures 1..11 wait 2 s doubling up to
// 5 min, so retries span about 23 min (at least 18 min) before FAILED.
export const OUTBOX_ATTEMPTS = 12;
const OUTBOX_BASE_DELAY_MS = 2_000;
export const OUTBOX_MAX_DELAY_MS = 300_000;
export function outboxRetryDelayMs(attempts: number, random = Math.random) {
	const capped = Math.min(
		OUTBOX_MAX_DELAY_MS,
		OUTBOX_BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1),
	);
	return Math.round(capped * (0.8 + 0.4 * random()));
}
// Internal operator/test-runner callbacks only; no RPC or environment switch.
type NotificationDeliveryHooks = {
	afterClaim?: (row: Models.DefaultRow) => Promise<void>;
	afterFence?: (row: Models.DefaultRow, transactionId: string) => Promise<void>;
	beforeAck?: (row: Models.DefaultRow, transactionId: string) => Promise<void>;
};

const isMissing = (e: unknown) => isAppwrite(e, 404);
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
function acknowledge(row: Models.DefaultRow, transactionId: string) {
	const c = notificationConnection();
	return c.db.updateRow({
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
}
/** False when the alert no longer applies: acknowledged, nobody is notified. */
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
	if (row.type === "PLAYER_MATCH" && !(await playerMatchDeliverable(row))) {
		await fenced(row, (transactionId) => acknowledge(row, transactionId));
		return false;
	}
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
			await acknowledge(row, transactionId);
		},
		hooks.afterFence,
	);
	return true;
}
// Explicit operator runner only, bounded both per invocation and per event. No scheduler.
// Push is best effort: the in-app notification is already acknowledged.
async function pushedCount(row: Models.DefaultRow) {
	try {
		return (await pushDelivered(row)).sent;
	} catch {
		return 0;
	}
}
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
		failed = 0,
		pushed = 0;
	for (const row of rows.rows) {
		let owned: Models.DefaultRow | null = null;
		try {
			owned = await claim(row);
			if (!owned) continue;
			await hooks.afterClaim?.(owned);
			if (!(await deliverClaim(owned, hooks))) continue;
			delivered++;
			pushed += await pushedCount(owned);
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
	return { examined: rows.rows.length, delivered, failed, pushed };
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
