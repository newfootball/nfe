import {
	fenceAccounts,
	isAccountActive,
} from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { createHash } from "node:crypto";
import { ID, Permission, Query, Role, TablesDB } from "node-appwrite";
import {
	AuthFailure,
	authReason,
	boundary,
	identity,
	isAppwrite,
	mutation,
	roleDB,
	type Viewer,
	withTransaction,
} from "./auth-context.server";
import { feedList, publicReadConnection } from "./feed.server";
import type { Validated } from "./input";
import {
	alertsOn,
	alertsSchema,
	forgetPlayerMatches,
} from "./saved-search-alerts.server";
import { requireScout, scoutedUsers, scoutVerified } from "./scouting.server";
import {
	parseSavedSearch,
	SAVED_SEARCH_LIMIT,
	type SavedSearchAlerts,
	type SavedSearchInput,
	type SavedSearchQuery,
	SHORTLIST_LIMIT,
	type ShortlistChange,
} from "./scouting-input";

class ListFull extends Error {}
const guard = <T>(run: () => Promise<T>) =>
	boundary<T, NonNullable<ReturnType<typeof authReason>> | "full">(run, {
		module: "scouting",
		mapError: (e) => (e instanceof ListFull ? "full" : authReason(e)),
	});
const writer = () => roleDB("START_APPWRITE_PROFILE_WRITER_KEY");
// Lists are private to their scout: rows grant read to the owner only.
const ownerOnly = (id: string) => [Permission.read(Role.user(id))];

async function scout(write = false) {
	if (write) mutation();
	const context = await identity();
	const c = publicReadConnection();
	const reader = c.reader();
	await requireScout(context.viewer, (tableId, queries) =>
		feedList(c, reader, tableId, queries),
	);
	return {
		viewer: context.viewer,
		c,
		own: new TablesDB(context.sessionClient),
	};
}
type Scout = Awaited<ReturnType<typeof scout>>;
async function ownRows(s: Scout, tableId: string, limit: number) {
	return feedList(s.c, s.own, tableId, [
		Query.equal("scoutId", s.viewer.id),
		Query.orderDesc("createdAt"),
		Query.orderDesc("$id"),
		Query.limit(limit),
	]);
}
function shortlistRowId(scoutId: string, playerId: string) {
	return createHash("sha256")
		.update(`${scoutId}:${playerId}`)
		.digest("hex")
		.slice(0, 32);
}

export function readShortlist() {
	return guard(async () => {
		const s = await scout();
		const ids = (await ownRows(s, "scout_shortlists", SHORTLIST_LIMIT)).map(
			(r) => String(r.playerId),
		);
		return { ids, users: await scoutedUsers(s.c, ids) };
	});
}
async function assertPlayer(s: Scout, id: string) {
	const [row] = await feedList(s.c, s.c.publicDB, "profiles", [
		Query.equal("$id", id),
		Query.equal("isOnboarded", true),
		Query.equal("userType", "PLAYER"),
		Query.select(["$id"]),
		Query.limit(1),
	]);
	if (!row || !(await isAccountActive(id))) throw new AuthFailure("forbidden");
}
async function createOwned(
	viewer: Viewer,
	others: string[],
	tableId: string,
	rowId: string,
	data: Record<string, unknown>,
) {
	const db = writer();
	await withTransaction(db, async (transactionId) => {
		await fenceAccounts(transactionId, [viewer.id, ...others]);
		await db.createRow({
			databaseId: publicReadConnection().databaseId,
			tableId,
			rowId,
			transactionId,
			data: { scoutId: viewer.id, ...data },
			permissions: ownerOnly(viewer.id),
		});
	});
}
async function removeRow(tableId: string, rowId: string) {
	try {
		await writer().deleteRow({
			databaseId: publicReadConnection().databaseId,
			tableId,
			rowId,
		});
	} catch (e) {
		// Already removed by a concurrent request.
		if (!isAppwrite(e, 404)) throw e;
	}
}
export function changeShortlist(input: Validated<ShortlistChange>) {
	return guard(async () => {
		const s = await scout(true);
		if (!input.valid) throw new AuthFailure("invalid");
		const { playerId, saved } = input.data;
		if (playerId === s.viewer.id) throw new AuthFailure("forbidden");
		const rowId = shortlistRowId(s.viewer.id, playerId);
		if (!saved) {
			await removeRow("scout_shortlists", rowId);
			return { saved };
		}
		await assertPlayer(s, playerId);
		const current = await ownRows(s, "scout_shortlists", SHORTLIST_LIMIT);
		if (current.some((r) => r.playerId === playerId)) return { saved };
		if (current.length >= SHORTLIST_LIMIT) throw new ListFull();
		try {
			await createOwned(s.viewer, [playerId], "scout_shortlists", rowId, {
				playerId,
				createdAt: new Date().toISOString(),
			});
		} catch (e) {
			// The unique (scoutId, playerId) index makes a concurrent add a no-op.
			if (!isAppwrite(e, 409)) throw e;
		}
		return { saved };
	});
}

export type SavedSearch = {
	id: string;
	name: string;
	search: SavedSearchQuery;
	// Null when this account cannot receive alerts yet.
	alerts: boolean | null;
};
async function alertsAvailable(s: Scout) {
	const reader = s.c.reader();
	return (
		(await alertsSchema()) &&
		(await scoutVerified(s.viewer.id, (tableId, queries) =>
			feedList(s.c, reader, tableId, queries),
		))
	);
}
async function ownSearch(s: Scout, id: string) {
	const [row] = await feedList(s.c, s.own, "scout_searches", [
		Query.equal("$id", id),
		Query.equal("scoutId", s.viewer.id),
		Query.limit(1),
	]);
	return row;
}
async function writeAlerts(rowId: string, since: string | null) {
	await writer().updateRow({
		databaseId: publicReadConnection().databaseId,
		tableId: "scout_searches",
		rowId,
		data: { alertsSince: since, checkedAt: since },
	});
}
export function readSavedSearches() {
	return guard(async () => {
		const s = await scout();
		const [rows, available] = await Promise.all([
			ownRows(s, "scout_searches", SAVED_SEARCH_LIMIT),
			alertsAvailable(s),
		]);
		return rows.flatMap((r): SavedSearch[] => {
			const search = parseSavedSearch(String(r.query));
			if (!search) return [];
			const alerts = available ? alertsOn(r) : null;
			return [{ id: r.$id, name: String(r.name), search, alerts }];
		});
	});
}
export function createSavedSearch(input: Validated<SavedSearchInput>) {
	return guard(async () => {
		const s = await scout(true);
		if (!input.valid) throw new AuthFailure("invalid");
		const query = JSON.stringify(input.data.search);
		if (query.length > 1000) throw new AuthFailure("invalid");
		const current = await ownRows(s, "scout_searches", SAVED_SEARCH_LIMIT);
		if (current.length >= SAVED_SEARCH_LIMIT) throw new ListFull();
		const id = ID.unique();
		await createOwned(s.viewer, [], "scout_searches", id, {
			name: input.data.name,
			query,
			createdAt: new Date().toISOString(),
		});
		return { id };
	});
}
export function deleteSavedSearch(input: Validated<{ id: string }>) {
	return guard(async () => {
		const s = await scout(true);
		if (!input.valid) throw new AuthFailure("invalid");
		const row = await ownSearch(s, input.data.id);
		if (!row) return { deleted: true as const };
		// The search goes last, so a failure on the way can be retried.
		if (await alertsSchema()) {
			await writeAlerts(row.$id, null);
			await forgetPlayerMatches(s.viewer.id, row.$id);
		}
		await removeRow("scout_searches", row.$id);
		return { deleted: true as const };
	});
}
export function changeSavedSearchAlerts(input: Validated<SavedSearchAlerts>) {
	return guard(async () => {
		const s = await scout(true);
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, enabled } = input.data;
		if (!(await alertsAvailable(s))) throw new AuthFailure("unavailable");
		const row = await ownSearch(s, id);
		if (!row) throw new AuthFailure("forbidden");
		// Asking twice keeps the first date, so no player is skipped.
		if (alertsOn(row) !== enabled)
			await writeAlerts(id, enabled ? new Date().toISOString() : null);
		return { enabled };
	});
}
