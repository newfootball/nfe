import "@tanstack/react-start/server-only";
import {
	Account,
	AppwriteException,
	type Models,
	Query,
	TablesDB,
	Users,
} from "node-appwrite";
import {
	type StartAccountDeletion,
	StartAccountDeletionSchema,
} from "./account-deletion-contract";
import {
	type DeletionOwner,
	reauthenticateDeletion,
} from "./account-deletion-reauth.server";
import {
	SUSPENDED,
	SUSPENSIONS_TABLE,
	suspensionLapsed,
} from "./account-suspension-contract";
import {
	AuthFailure,
	client,
	configuration,
	identity,
	mutation,
} from "./auth-context.server";
import type { Validated } from "./profile-input";

const anchors = "account_lifecycle_anchors";
const operations = "account_lifecycle_operations";
export function accountLifecycleConnection() {
	const config = configuration();
	const databaseId = process.env.START_APPWRITE_DATABASE;
	const key = process.env.START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY;
	if (
		!databaseId ||
		!key ||
		Object.entries(process.env).some(
			([name, value]) =>
				name.startsWith("START_APPWRITE_") &&
				name.endsWith("_KEY") &&
				name !== "START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY" &&
				value === key,
		)
	)
		throw new AuthFailure("unavailable");
	return { databaseId, key, db: new TablesDB(client(config).setKey(key)) };
}
async function optional(
	db: TablesDB,
	databaseId: string,
	tableId: string,
	rowId: string,
): Promise<Models.DefaultRow | null> {
	try {
		return await db.getRow<Models.DefaultRow>({ databaseId, tableId, rowId });
	} catch (e) {
		if (
			e instanceof AppwriteException &&
			e.code === 404 &&
			e.type === "row_not_found"
		)
			return null;
		throw e;
	}
}
const ACTIVE_BATCH = 100;
function chunked(ids: readonly string[]) {
	const chunks: string[][] = [];
	for (let i = 0; i < ids.length; i += ACTIVE_BATCH)
		chunks.push(ids.slice(i, i + ACTIVE_BATCH));
	return chunks;
}
/** Suspended accounts whose fixed term has ended: they count as active again. */
export async function lapsedSuspensionsWith(
	db: Pick<TablesDB, "listRows">,
	databaseId: string,
	userIds: readonly string[],
	now = Date.now(),
) {
	const lapsed = new Set<string>();
	await Promise.all(
		chunked([...new Set(userIds)]).map(async (chunk) => {
			const { rows } = await db.listRows<Models.DefaultRow>({
				databaseId,
				tableId: SUSPENSIONS_TABLE,
				total: false,
				queries: [
					Query.equal("$id", chunk),
					Query.select(["$id", "endsAt"]),
					Query.limit(chunk.length),
				],
			});
			for (const row of rows)
				if (suspensionLapsed(row.endsAt, now)) lapsed.add(row.$id);
		}),
	);
	return lapsed;
}
async function usable(
	db: Pick<TablesDB, "listRows">,
	databaseId: string,
	row: Models.DefaultRow | null | undefined,
) {
	if (!row || row.state === "ACTIVE") return true;
	if (row.state !== SUSPENDED) return false;
	return (await lapsedSuspensionsWith(db, databaseId, [row.$id])).has(row.$id);
}
export async function isAccountActive(userId: string) {
	const { db, databaseId } = accountLifecycleConnection();
	const row = await optional(db, databaseId, anchors, userId);
	return usable(db, databaseId, row);
}
export async function activeAccountsWith(
	db: Pick<TablesDB, "listRows">,
	databaseId: string,
	userIds: readonly string[],
) {
	const ids = [...new Set(userIds)];
	const inactive = new Set<string>();
	const suspended: string[] = [];
	await Promise.all(
		chunked(ids).map(async (chunk) => {
			const { rows } = await db.listRows<Models.DefaultRow>({
				databaseId,
				tableId: anchors,
				total: false,
				queries: [
					Query.equal("$id", chunk),
					Query.select(["$id", "state"]),
					Query.limit(chunk.length),
				],
			});
			for (const row of rows) {
				if (row.state === "ACTIVE") continue;
				inactive.add(row.$id);
				if (row.state === SUSPENDED) suspended.push(row.$id);
			}
		}),
	);
	if (suspended.length)
		for (const id of await lapsedSuspensionsWith(db, databaseId, suspended))
			inactive.delete(id);
	return new Set(ids.filter((id) => !inactive.has(id)));
}
export function activeAccounts(userIds: readonly string[]) {
	if (!userIds.length) return Promise.resolve(new Set<string>());
	const { db, databaseId } = accountLifecycleConnection();
	return activeAccountsWith(db, databaseId, userIds);
}
export async function requireActiveAccount(userId: string) {
	if (!(await isAccountActive(userId))) throw new AuthFailure("forbidden");
}
async function anchor(
	db: TablesDB,
	databaseId: string,
	transactionId: string,
	userId: string,
	state: "ACTIVE" | "PREPARING",
	operationId: string | null,
) {
	const ref = { databaseId, tableId: anchors, rowId: userId };
	const before = await optional(db, databaseId, anchors, userId);
	if (!(await usable(db, databaseId, before)))
		throw new AuthFailure("forbidden");
	const data = { state, operationId, updatedAt: new Date().toISOString() };
	try {
		if (before) await db.updateRow({ ...ref, transactionId, data });
		else await db.createRow({ ...ref, transactionId, data, permissions: [] });
	} catch (error) {
		if (error instanceof AppwriteException && error.code === 409) {
			const live = await optional(db, databaseId, anchors, userId);
			if (!(await usable(db, databaseId, live)))
				throw new AuthFailure("forbidden");
			if (
				!before &&
				live?.state === "ACTIVE" &&
				error.type === "row_already_exists"
			)
				throw new AppwriteException(
					"Account anchor contention",
					409,
					"account_anchor_conflict",
				);
		}
		throw error;
	}
	// A committed withdrawal before our staged write must be noticed; a later
	// withdrawal conflicts on this same row at transaction commit.
	const live = await optional(db, databaseId, anchors, userId);
	if (!(await usable(db, databaseId, live))) throw new AuthFailure("forbidden");
	if (before ? !live || live.$updatedAt !== before.$updatedAt : !!live)
		throw new AppwriteException(
			"Account anchor contention",
			409,
			"account_anchor_conflict",
		);
}
export async function fenceAccountsWith(
	db: TablesDB,
	databaseId: string,
	transactionId: string,
	ids: readonly string[],
) {
	for (const id of [...new Set(ids)].sort()) {
		if (!id) throw new AuthFailure("invalid");
		await anchor(db, databaseId, transactionId, id, "ACTIVE", null);
	}
}
export async function fenceAccounts(
	transactionId: string,
	ids: readonly string[],
) {
	const { db, databaseId } = accountLifecycleConnection();
	return fenceAccountsWith(db, databaseId, transactionId, ids);
}

// Internal only. No RPC exports this function until the full deletion lifecycle exists.
export async function beginAccountDeletion(
	input: Validated<StartAccountDeletion>,
) {
	let owner: DeletionOwner | undefined;
	return beginAuthorized(input, {
		checkOrigin: mutation,
		getIdentity: async () => {
			const { user, session } = await identity();
			owner = {
				id: user.$id,
				email: user.email,
				hasPassword: Boolean(user.passwordUpdate),
				sessionCreatedAt: session.$createdAt,
			};
			return user.$id;
		},
		reauthenticate: (password) => {
			if (!owner) throw new AuthFailure("unauthorized");
			const config = configuration();
			return reauthenticateDeletion(owner, password, {
				verify: (email, secret) =>
					new Account(client(config)).createEmailPasswordSession({
						email,
						password: secret,
					}),
				revoke: (userId, sessionId) =>
					new Users(
						client(config).setKey(accountLifecycleConnection().key),
					).deleteSession({ userId, sessionId }),
			});
		},
		start: async (ownerId, operationId) => {
			const { db, databaseId } = accountLifecycleConnection();
			return beginAccountDeletionWith(db, databaseId, ownerId, operationId);
		},
	});
}
export async function beginAuthorized(
	input: Validated<StartAccountDeletion>,
	services: {
		checkOrigin: () => unknown;
		getIdentity: () => Promise<string>;
		reauthenticate: (password: string | undefined) => Promise<unknown>;
		start: (
			ownerId: string,
			operationId: string,
		) => Promise<{ operationId: string; phase: string }>;
	},
) {
	services.checkOrigin();
	const ownerId = await services.getIdentity();
	if (!ownerId || !input.valid) throw new AuthFailure("invalid");
	const parsed = StartAccountDeletionSchema.safeParse(input.data);
	if (!parsed.success) throw new AuthFailure("invalid");
	await services.reauthenticate(parsed.data.password);
	return services.start(ownerId, parsed.data.requestId);
}

export async function beginAccountDeletionWith(
	db: TablesDB,
	databaseId: string,
	ownerId: string,
	operationId: string,
) {
	for (let attempt = 0; attempt < 4; attempt++) {
		try {
			return await beginOnce(db, databaseId, ownerId, operationId);
		} catch (error) {
			if (
				!(error instanceof AppwriteException && error.code === 409) ||
				attempt === 3
			)
				throw error;
		}
	}
	throw new AuthFailure("unavailable");
}
async function beginOnce(
	db: TablesDB,
	databaseId: string,
	ownerId: string,
	operationId: string,
) {
	const previous = await optional(db, databaseId, operations, operationId);
	if (previous) {
		if (previous.ownerId !== ownerId) throw new AuthFailure("forbidden");
		return { operationId, phase: String(previous.phase) };
	}
	const tx = await db.createTransaction({ ttl: 60 });
	try {
		await anchor(db, databaseId, tx.$id, ownerId, "PREPARING", operationId);
		const now = new Date().toISOString();
		await db.createRow({
			databaseId,
			tableId: operations,
			rowId: operationId,
			transactionId: tx.$id,
			data: {
				ownerId,
				phase: "PREPARING",
				step: 0,
				createdAt: now,
				updatedAt: now,
			},
			permissions: [],
		});
		await db.updateTransaction({ transactionId: tx.$id, commit: true });
		return { operationId, phase: "PREPARING" };
	} catch (e) {
		try {
			await db.updateTransaction({ transactionId: tx.$id, rollback: true });
		} catch {}
		throw e;
	}
}
