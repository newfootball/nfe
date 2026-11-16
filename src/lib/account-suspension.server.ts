import "@tanstack/react-start/server-only";
import {
	AppwriteException,
	ID,
	type Models,
	Query,
	type TablesDB,
	Users,
} from "node-appwrite";
import {
	accountLifecycleConnection,
	lapsedSuspensionsWith,
} from "./account-lifecycle-anchor.server";
import {
	type AccountSuspensionDTO,
	acceptableEnd,
	type ReinstateInput,
	SUSPENDED,
	SUSPENSION_EVENTS_TABLE,
	SUSPENSIONS_TABLE,
	type SuspendInput,
} from "./account-suspension-contract";
import {
	AuthFailure,
	boundary,
	client,
	configuration,
	identity,
	mutation,
} from "./auth-context.server";
import type { Validated } from "./profile-input";
import { reportUnexpected } from "./server-failure.server";

const anchors = "account_lifecycle_anchors";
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
export type SuspensionServices = {
	checkOrigin: () => unknown;
	getAdmin: () => Promise<{ id: string }>;
	db: Db;
	databaseId: string;
	revokeSessions: (userId: string) => Promise<unknown>;
	isAdmin: (userId: string) => Promise<boolean>;
	now: () => number;
};

async function optional(
	db: Db,
	databaseId: string,
	tableId: string,
	rowId: string,
): Promise<Models.DefaultRow | null> {
	try {
		return await db.getRow<Models.DefaultRow>({ databaseId, tableId, rowId });
	} catch (e) {
		if (e instanceof AppwriteException && e.code === 404) return null;
		throw e;
	}
}

async function inTransaction<T>(db: Db, run: (tx: string) => Promise<T>) {
	const tx = (await db.createTransaction({ ttl: 60 })).$id;
	try {
		const value = await run(tx);
		await db.updateTransaction({ transactionId: tx, commit: true });
		return value;
	} catch (error) {
		try {
			await db.updateTransaction({ transactionId: tx, rollback: true });
		} catch {}
		throw error;
	}
}

async function writeAnchor(
	s: SuspensionServices,
	tx: string,
	userId: string,
	before: Models.DefaultRow | null,
	data: { state: string; operationId: string | null; updatedAt: string },
) {
	const ref = { databaseId: s.databaseId, tableId: anchors, rowId: userId };
	if (before) await s.db.updateRow({ ...ref, transactionId: tx, data });
	else
		await s.db.createRow({ ...ref, transactionId: tx, data, permissions: [] });
	// A concurrent lifecycle change committed since our read wins: stop here.
	const live = await optional(s.db, s.databaseId, anchors, userId);
	if (before ? live?.$updatedAt !== before.$updatedAt : live)
		throw new AuthFailure("forbidden");
}

async function revoke(s: SuspensionServices, userId: string) {
	try {
		await s.revokeSessions(userId);
		return true;
	} catch (error) {
		// The anchor already refuses every request of the account; report only.
		reportUnexpected("account-suspension", error);
		return false;
	}
}

async function authorize<T>(
	input: Validated<T>,
	s: SuspensionServices,
	userId: (data: T) => string,
) {
	s.checkOrigin();
	const admin = await s.getAdmin();
	if (!input.valid) throw new AuthFailure("invalid");
	const target = userId(input.data);
	if (target === admin.id) throw new AuthFailure("forbidden");
	if (!(await optional(s.db, s.databaseId, "profiles", target)))
		throw new AuthFailure("forbidden");
	return { admin, data: input.data };
}

export async function suspendWith(
	input: Validated<SuspendInput>,
	s: SuspensionServices,
) {
	const { admin, data } = await authorize(input, s, (d) => d.userId);
	if (await s.isAdmin(data.userId)) throw new AuthFailure("forbidden");
	const now = s.now();
	if (!acceptableEnd(data.endsAt, now)) throw new AuthFailure("invalid");
	const endsAt = data.endsAt ? new Date(data.endsAt).toISOString() : null;
	const before = await optional(s.db, s.databaseId, anchors, data.userId);
	if (
		before &&
		before.state !== "ACTIVE" &&
		!(
			before.state === SUSPENDED &&
			(await lapsedSuspensionsWith(s.db, s.databaseId, [data.userId], now)).has(
				data.userId,
			)
		)
	)
		throw new AuthFailure("forbidden");
	const at = new Date(now).toISOString();
	const eventId = ID.unique();
	await inTransaction(s.db, async (tx) => {
		await writeAnchor(s, tx, data.userId, before, {
			state: SUSPENDED,
			operationId: eventId,
			updatedAt: at,
		});
		const terms = {
			reason: data.reason,
			endsAt,
			actorId: admin.id,
			eventId,
			suspendedAt: at,
		};
		const ref = {
			databaseId: s.databaseId,
			tableId: SUSPENSIONS_TABLE,
			rowId: data.userId,
			transactionId: tx,
		};
		if (await optional(s.db, s.databaseId, SUSPENSIONS_TABLE, data.userId))
			await s.db.updateRow({ ...ref, data: terms });
		else await s.db.createRow({ ...ref, data: terms, permissions: [] });
		await s.db.createRow({
			databaseId: s.databaseId,
			tableId: SUSPENSION_EVENTS_TABLE,
			rowId: eventId,
			transactionId: tx,
			permissions: [],
			data: {
				userId: data.userId,
				actorId: admin.id,
				action: "SUSPEND",
				reason: data.reason,
				endsAt,
				occurredAt: at,
			},
		});
	});
	return {
		userId: data.userId,
		suspended: true as const,
		sessionsRevoked: await revoke(s, data.userId),
	};
}

export async function reinstateWith(
	input: Validated<ReinstateInput>,
	s: SuspensionServices,
) {
	const { admin, data } = await authorize(input, s, (d) => d.userId);
	const before = await optional(s.db, s.databaseId, anchors, data.userId);
	if (before?.state !== SUSPENDED) throw new AuthFailure("forbidden");
	const at = new Date(s.now()).toISOString();
	await inTransaction(s.db, async (tx) => {
		await writeAnchor(s, tx, data.userId, before, {
			state: "ACTIVE",
			operationId: null,
			updatedAt: at,
		});
		if (await optional(s.db, s.databaseId, SUSPENSIONS_TABLE, data.userId))
			await s.db.deleteRow({
				databaseId: s.databaseId,
				tableId: SUSPENSIONS_TABLE,
				rowId: data.userId,
				transactionId: tx,
			});
		await s.db.createRow({
			databaseId: s.databaseId,
			tableId: SUSPENSION_EVENTS_TABLE,
			rowId: ID.unique(),
			transactionId: tx,
			permissions: [],
			data: {
				userId: data.userId,
				actorId: admin.id,
				action: "REINSTATE",
				reason: data.reason || null,
				endsAt: null,
				occurredAt: at,
			},
		});
	});
	return { userId: data.userId, suspended: false as const };
}

/** Current, still-applying suspensions of the listed accounts. */
export async function suspensionsWith(
	db: Pick<TablesDB, "listRows">,
	databaseId: string,
	userIds: readonly string[],
	now = Date.now(),
) {
	const result = new Map<string, AccountSuspensionDTO>();
	const ids = [...new Set(userIds)];
	if (!ids.length) return result;
	const { rows } = await db.listRows<Models.DefaultRow>({
		databaseId,
		tableId: anchors,
		total: false,
		queries: [
			Query.equal("$id", ids),
			Query.select(["$id", "state"]),
			Query.limit(ids.length),
		],
	});
	const suspended = rows.filter((r) => r.state === SUSPENDED);
	if (!suspended.length) return result;
	const terms = await db.listRows<Models.DefaultRow>({
		databaseId,
		tableId: SUSPENSIONS_TABLE,
		total: false,
		queries: [
			Query.equal(
				"$id",
				suspended.map((r) => r.$id),
			),
			Query.limit(suspended.length),
		],
	});
	for (const t of terms.rows) {
		const endsAt = typeof t.endsAt === "string" ? t.endsAt : null;
		if (endsAt && Date.parse(endsAt) <= now) continue;
		result.set(t.$id, {
			reason: String(t.reason),
			endsAt,
			suspendedAt: String(t.suspendedAt),
		});
	}
	return result;
}

function services(): SuspensionServices {
	const { db, databaseId, key } = accountLifecycleConnection();
	return {
		checkOrigin: mutation,
		getAdmin: async () => {
			const { viewer } = await identity();
			if (viewer.role !== "admin") throw new AuthFailure("forbidden");
			return viewer;
		},
		db,
		databaseId,
		revokeSessions: (userId) =>
			new Users(client(configuration()).setKey(key)).deleteSessions({
				userId,
			}),
		isAdmin: async (userId) =>
			(
				await new Users(client(configuration()).setKey(key)).get({ userId })
			).labels.includes("admin"),
		now: Date.now,
	};
}
export function suspendAccount(input: Validated<SuspendInput>) {
	return boundary(() => suspendWith(input, services()), "account-suspension");
}
export function reinstateAccount(input: Validated<ReinstateInput>) {
	return boundary(() => reinstateWith(input, services()), "account-suspension");
}
export function accountSuspensions(userIds: readonly string[]) {
	const { db, databaseId } = accountLifecycleConnection();
	return suspensionsWith(db, databaseId, userIds);
}
