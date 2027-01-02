import {
	activeAccounts,
	isAccountActive,
} from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { type Models, Query } from "node-appwrite";
import { appwriteDatabaseId, isAppwrite, roleDB } from "./auth-context.server";
import type { NotificationEvent } from "./notification-contract";
import {
	NotificationContention,
	notificationConnection,
	notificationId,
	notificationTransaction,
	schemaApplied,
	stageNotification,
} from "./notification-staging.server";
import { blockedAmong } from "./safety.server";
import { nearbyPlayerQueries, scoutVerified } from "./scouting.server";
import { parseSavedSearch, type SavedSearchQuery } from "./scouting-input";

const TABLE = "scout_searches";
const DAY_MS = 86_400_000;
// A profile transaction commits shortly after its rows are dated: wait for it.
const SETTLE_MS = 120_000;
const PAGE = 100;
type Limits = {
	now?: number;
	searches?: number;
	alerts?: number;
	pages?: number;
	budgetMs?: number;
};

/** Alerts need the PLAYER_MATCH type and the scout_searches alert columns. */
export async function alertsSchema() {
	return (
		(await schemaApplied("notification-v4")) &&
		(await schemaApplied("scouting-v4"))
	);
}
export const alertsOn = (row: Models.DefaultRow) =>
	Boolean(row.alertsSince && row.checkedAt);
// Runs without a request, unlike the feed reader.
function reader() {
	const db = roleDB("START_APPWRITE_FEED_READER_KEY"),
		databaseId = appwriteDatabaseId();
	return async (tableId: string, queries: string[]) =>
		(await db.listRows({ databaseId, tableId, queries, total: false })).rows;
}
async function canReceive(scoutId: string) {
	// Admins get no exception here: an alert needs a verified scout.
	const [verified, active] = await Promise.all([
		scoutVerified(scoutId, reader()),
		isAccountActive(scoutId),
	]);
	return verified && active;
}
async function reachable(scoutId: string, ids: string[]) {
	if (!ids.length) return new Set<string>();
	const [players, active, blocked] = await Promise.all([
		reader()("profiles", [
			Query.equal("$id", ids),
			Query.equal("isOnboarded", true),
			Query.equal("userType", "PLAYER"),
			Query.select(["$id"]),
			Query.limit(ids.length),
		]),
		activeAccounts(ids),
		blockedAmong(scoutId, ids),
	]);
	const known = new Set(players.map((r) => r.$id));
	return new Set(
		ids.filter((id) => known.has(id) && active.has(id) && !blocked.has(id)),
	);
}
const matching = (search: SavedSearchQuery, scoutId: string) => [
	...nearbyPlayerQueries({ ...search, open: true }),
	Query.notEqual("$id", scoutId),
];
const playerMatchEventId = (searchId: string, playerId: string) =>
	`player-match:${searchId}:${playerId}`;

/** Rechecked when the alert is sent: everything may have changed since. */
export async function playerMatchDeliverable(row: Models.DefaultRow) {
	const scoutId = String(row.recipientId),
		playerId = String(row.targetId);
	const [saved] = await reader()(TABLE, [
		Query.equal("$id", String(row.entityId)),
		Query.equal("scoutId", scoutId),
		Query.limit(1),
	]);
	const search =
		saved && alertsOn(saved) ? parseSavedSearch(String(saved.query)) : null;
	if (!search || !(await canReceive(scoutId))) return false;
	if (!(await reachable(scoutId, [playerId])).has(playerId)) return false;
	const match = await reader()("profile_locations", [
		...matching(search, scoutId),
		Query.equal("$id", playerId),
		Query.select(["$id"]),
		Query.limit(1),
	]);
	return match.length > 0;
}

// Turning alerts off, deleting the search or another worker changes the row:
// the fresh read or the commit then conflicts and nothing is staged.
async function commit(
	row: Models.DefaultRow,
	data: { checkedAt: string; alertsSince?: string },
	events: NotificationEvent[] = [],
) {
	const c = notificationConnection(),
		ref = { databaseId: c.databaseId, tableId: TABLE, rowId: row.$id },
		searches = roleDB("START_APPWRITE_PROFILE_WRITER_KEY");
	await notificationTransaction(c.db, async (transactionId) => {
		await searches.updateRow({ ...ref, transactionId, data });
		const [current] = await reader()(TABLE, [
			Query.equal("$id", row.$id),
			Query.limit(1),
		]);
		if (current?.$updatedAt !== row.$updatedAt)
			throw new NotificationContention();
		for (const event of events) await stageNotification(transactionId, event);
	});
}
async function alreadyStaged(ids: string[]) {
	const c = notificationConnection();
	const { rows } = await c.db.listRows({
		databaseId: c.databaseId,
		tableId: "notification_outbox_v1",
		queries: [
			Query.equal("$id", ids),
			Query.select(["$id"]),
			Query.limit(ids.length),
		],
		total: false,
	});
	return new Set(rows.map((r) => r.$id));
}
async function checkSearch(
	row: Models.DefaultRow,
	now: number,
	limit: { alerts: number; pages: number },
) {
	const checkedAt = new Date(now).toISOString(),
		scoutId = String(row.scoutId),
		search = parseSavedSearch(String(row.query));
	const until = new Date(now - SETTLE_MS).toISOString();
	// Nothing is caught up later for a search that could not alert today.
	if (!search || !(await canReceive(scoutId))) {
		await commit(row, { checkedAt, alertsSince: until });
		return 0;
	}
	const found: string[] = [];
	let since = new Date(String(row.alertsSince)).toISOString(),
		complete = false;
	for (let page = 0; page < limit.pages && !complete; page++) {
		const candidates = await reader()("profile_locations", [
			...matching(search, scoutId),
			Query.greaterThanEqual("$updatedAt", since),
			Query.lessThanEqual("$updatedAt", until),
			Query.orderAsc("$updatedAt"),
			Query.orderAsc("$id"),
			Query.limit(PAGE),
			Query.select(["$id", "$updatedAt"]),
		]);
		const last = candidates.at(-1);
		if (!last) {
			complete = true;
			break;
		}
		const ids = candidates.map((r) => r.$id),
			eventRow = (id: string) =>
				notificationId(playerMatchEventId(row.$id, id));
		const [allowed, seen] = await Promise.all([
			reachable(scoutId, ids),
			alreadyStaged(ids.map(eventRow)),
		]);
		const start = since;
		for (const candidate of candidates) {
			const id = candidate.$id;
			if (allowed.has(id) && !seen.has(eventRow(id)) && !found.includes(id)) {
				if (found.length === limit.alerts) break;
				found.push(id);
			}
			since = new Date(candidate.$updatedAt).toISOString();
		}
		if (since !== new Date(last.$updatedAt).toISOString()) break;
		if (found.length === limit.alerts) break;
		complete = candidates.length < PAGE;
		// A whole page sharing one date cannot be paged by date: step over it.
		if (!complete && since === start)
			since = new Date(Date.parse(since) + 1).toISOString();
	}
	const alertsSince =
		complete && until > since && found.length < limit.alerts ? until : since;
	await commit(
		row,
		{ checkedAt, alertsSince },
		found.map((playerId) => ({
			version: 1,
			eventId: playerMatchEventId(row.$id, playerId),
			type: "PLAYER_MATCH",
			actorId: playerId,
			recipientId: scoutId,
			targetId: playerId,
			entityId: row.$id,
			occurredAt: checkedAt,
		})),
	);
	return found.length;
}

/** Checks each alerting search once a day; counts only, never an id. */
export async function consumeSavedSearchAlerts({
	now = Date.now(),
	searches = 20,
	alerts = 5,
	pages = 5,
	budgetMs = 5_000,
}: Limits = {}) {
	const result = { checked: 0, alerted: 0, failed: 0 };
	if (!(await alertsSchema())) return result;
	const deadline = Date.now() + budgetMs;
	const due = await reader()(TABLE, [
		Query.isNotNull("alertsSince"),
		Query.lessThanEqual("checkedAt", new Date(now - DAY_MS).toISOString()),
		Query.orderAsc("checkedAt"),
		Query.limit(searches),
	]);
	for (const row of due) {
		if (Date.now() > deadline) break;
		try {
			result.alerted += await checkSearch(row, now, { alerts, pages });
			result.checked++;
		} catch (error) {
			if (error instanceof NotificationContention) continue;
			result.failed++;
			// Move on: one broken search must not hold back the others.
			try {
				await commit(row, { checkedAt: new Date(now).toISOString() });
			} catch {}
		}
	}
	return result;
}

/**
 * Alerts are already off. Deleting an outbox row conflicts with a delivery in
 * progress, so no notification can appear after its own page is emptied.
 */
export async function forgetPlayerMatches(scoutId: string, searchId: string) {
	const { db, databaseId } = notificationConnection();
	const page = async (tableId: string, queries: string[]) =>
		(
			await db.listRows({
				databaseId,
				tableId,
				queries: [...queries, Query.select(["$id"]), Query.limit(25)],
				total: false,
			})
		).rows;
	const remove = (tableId: string, rows: Models.DefaultRow[]) =>
		Promise.all(
			rows.map(async ({ $id: rowId }) => {
				try {
					await db.deleteRow({ databaseId, tableId, rowId });
				} catch (e) {
					if (!isAppwrite(e, 404)) throw e;
				}
			}),
		);
	for (const tableId of ["notification_outbox_v1", "notifications_v1"])
		for (;;) {
			const rows = await page(tableId, [
				Query.equal("recipientId", scoutId),
				Query.equal("type", "PLAYER_MATCH"),
				Query.equal("entityId", searchId),
			]);
			if (!rows.length) break;
			if (tableId === "notification_outbox_v1")
				for (const row of rows)
					for (;;) {
						const children = await page("notification_recovery_v1", [
							Query.equal("outboxId", row.$id),
						]);
						if (!children.length) break;
						await remove("notification_recovery_v1", children);
					}
			await remove(tableId, rows);
		}
}
