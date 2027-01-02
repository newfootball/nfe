import "@tanstack/react-start/server-only";
import { type Models, Query, type TablesDB } from "node-appwrite";
import {
	type AccountExportStatus,
	canRequestExport,
	EXPORT_AVAILABLE_MS,
	EXPORT_ID_PATTERN,
	EXPORT_LEASE_MS,
	EXPORT_MAX_ATTEMPTS,
	EXPORT_ROW_CAP,
	exportStatus,
} from "./account-export-contract";
import { buildExportDocument } from "./account-export-document";
import {
	deleteExportObjects,
	putExportObject,
	signExportDownload,
} from "./account-export-storage.server";
import {
	accountLifecycleConnection,
	isAccountActive,
} from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	boundary,
	configuration,
	identity,
	isAppwrite,
	mutation,
	withTransaction,
} from "./auth-context.server";

const exportTable = "account_data_exports";
const page = 100;
const failedRetentionMs = 24 * 60 * 60_000;
class ExportContention extends Error {}
type Row = Models.DefaultRow;
type Db = { db: TablesDB; databaseId: string };

const ref = (databaseId: string, rowId: string, transactionId?: string) => ({
	databaseId,
	tableId: exportTable,
	rowId,
	transactionId,
});
const appwriteError = (e: unknown, code: number, ...types: string[]) =>
	isAppwrite(e, code) && (types.length === 0 || types.includes(String(e.type)));
const tableMissing = (e: unknown) =>
	appwriteError(e, 404, "table_not_found", "collection_not_found");

async function latestExport({ db, databaseId }: Db, ownerId: string) {
	const found = await db.listRows<Row>({
		databaseId,
		tableId: exportTable,
		queries: [
			Query.equal("ownerId", ownerId),
			Query.orderDesc("requestedAt"),
			Query.limit(1),
		],
		total: false,
	});
	return found.rows[0] ?? null;
}

// The next row id is derived from the previous one: two concurrent requests
// for the same window collide on the same id instead of both being accepted.
export function nextExportId(ownerId: string, previousId: string | null) {
	return new Bun.CryptoHasher("sha256")
		.update(`account-export-v1:${ownerId}:${previousId ?? "none"}`)
		.digest("hex")
		.slice(0, 36);
}

export async function requestAccountExport(
	ownerId: string,
	account: Record<string, unknown>,
	now = Date.now(),
): Promise<AccountExportStatus> {
	const connection = accountLifecycleConnection();
	const latest = await latestExport(connection, ownerId);
	if (latest && !canRequestExport(latest, now))
		return exportStatus(latest, now, true);
	const at = new Date(now).toISOString();
	try {
		const created = await connection.db.createRow<Row>({
			...ref(connection.databaseId, nextExportId(ownerId, latest?.$id ?? null)),
			data: {
				ownerId,
				state: "QUEUED",
				accountJson: JSON.stringify(account),
				objectKey: null,
				versionId: null,
				token: null,
				leaseUntil: null,
				attempts: 0,
				requestedAt: at,
				readyAt: null,
				expiresAt: null,
				updatedAt: at,
			},
			permissions: [],
		});
		return exportStatus(created, now);
	} catch (e) {
		if (!appwriteError(e, 409)) throw e;
		return exportStatus(await latestExport(connection, ownerId), now, true);
	}
}

export const requestOwnAccountExport = () =>
	boundary(async () => {
		mutation();
		const { user } = await identity();
		return requestAccountExport(user.$id, {
			id: user.$id,
			name: user.name,
			email: user.email,
			emailVerification: user.emailVerification,
			registration: user.registration,
		});
	});

export const readOwnAccountExport = () =>
	boundary(async () => {
		const { user } = await identity();
		return exportStatus(
			await latestExport(accountLifecycleConnection(), user.$id),
			Date.now(),
		);
	});

async function collect(
	{ db, databaseId }: Db,
	tableId: string,
	field: string,
	value: string,
	truncated: string[],
	label = tableId,
) {
	const out: Row[] = [];
	let cursor: string | undefined;
	while (out.length < EXPORT_ROW_CAP) {
		const found = await db.listRows<Row>({
			databaseId,
			tableId,
			queries: [
				Query.equal(field, value),
				Query.orderAsc("$id"),
				Query.limit(page),
				...(cursor ? [Query.cursorAfter(cursor)] : []),
			],
			total: false,
		});
		out.push(...found.rows);
		if (found.rows.length < page) return out;
		cursor = found.rows.at(-1)?.$id;
	}
	truncated.push(label);
	return out.slice(0, EXPORT_ROW_CAP);
}

async function optionalRow(
	{ db, databaseId }: Db,
	tableId: string,
	id: string,
) {
	try {
		return await db.getRow<Row>({ databaseId, tableId, rowId: id });
	} catch (e) {
		if (appwriteError(e, 404)) return null;
		throw e;
	}
}

// Scout lists and safety rows come from separately provisioned schemas.
async function optionalTable(read: () => Promise<Row[]>) {
	try {
		return await read();
	} catch (e) {
		if (tableMissing(e)) return [];
		throw e;
	}
}
export async function gatherExport(
	connection: Db,
	ownerId: string,
	account: Record<string, unknown>,
) {
	const truncated: string[] = [];
	const by = (table: string, field: string, label?: string) =>
		collect(connection, table, field, ownerId, truncated, label);
	const [sent, received] = [
		await by("messages", "fromUserId", "messages.sent"),
		await by("messages", "toUserId", "messages.received"),
	];
	return {
		account,
		profile: await optionalRow(connection, "profiles", ownerId),
		privateProfile: await optionalRow(connection, "private_profiles", ownerId),
		posts: await by("posts", "userId"),
		media: await by("media_assets", "ownerId"),
		comments: await by("comments", "userId"),
		likes: await by("likes", "userId"),
		favorites: await by("favorites", "userId"),
		following: await by("follows", "followerId", "follows.following"),
		followers: await by("follows", "followingId", "follows.followers"),
		messageImages: [
			...(await optionalTable(() =>
				by("message_images", "fromUserId", "messages.sentImages"),
			)),
			...(await optionalTable(() =>
				by("message_images", "toUserId", "messages.receivedImages"),
			)),
		],
		messages: [...sent, ...received.filter((m) => m.fromUserId !== ownerId)],
		shortlist: await optionalTable(() =>
			by("scout_shortlists", "scoutId", "scouting.shortlist"),
		),
		savedSearches: await optionalTable(() =>
			by("scout_searches", "scoutId", "scouting.savedSearches"),
		),
		blocks: await optionalTable(() => by("blocks", "blockerId")),
		reports: await optionalTable(() => by("content_reports", "userId")),
		truncated,
	};
}

const leaseLive = (row: Row, now: number) =>
	typeof row.leaseUntil === "string" && Date.parse(row.leaseUntil) > now;
const exportClaimable = (row: Row, now: number) =>
	row.state === "QUEUED" || (row.state === "RUNNING" && !leaseLive(row, now));

async function claim({ db, databaseId }: Db, id: string, token: string) {
	return withTransaction(db, async (tx) => {
		await db.updateRow({
			...ref(databaseId, id, tx),
			data: { updatedAt: new Date().toISOString() },
		});
		const live = await db.getRow<Row>(ref(databaseId, id));
		if (!exportClaimable(live, Date.now())) throw new ExportContention();
		return db.updateRow<Row>({
			...ref(databaseId, id, tx),
			data: {
				state: "RUNNING",
				token,
				leaseUntil: new Date(Date.now() + EXPORT_LEASE_MS).toISOString(),
				attempts: Number(live.attempts ?? 0) + 1,
				updatedAt: new Date().toISOString(),
			},
		});
	});
}

// Only the run that still holds the lease may record its outcome.
async function settle(
	{ db, databaseId }: Db,
	id: string,
	token: string,
	data: Record<string, unknown>,
) {
	return withTransaction(db, async (tx) => {
		await db.updateRow({
			...ref(databaseId, id, tx),
			data: { updatedAt: new Date().toISOString() },
		});
		const live = await db.getRow<Row>(ref(databaseId, id));
		if (live.token !== token || !leaseLive(live, Date.now()))
			throw new ExportContention();
		return db.updateRow<Row>({
			...ref(databaseId, id, tx),
			data: {
				...data,
				token: null,
				leaseUntil: null,
				updatedAt: new Date().toISOString(),
			},
		});
	});
}

async function erase({ db, databaseId }: Db, row: Row) {
	await deleteExportObjects(row.$id);
	try {
		await db.deleteRow(ref(databaseId, row.$id));
	} catch (e) {
		if (!appwriteError(e, 404)) throw e;
	}
}

function parseAccount(row: Row) {
	try {
		const value = JSON.parse(String(row.accountJson ?? "{}"));
		return value && typeof value === "object" ? value : {};
	} catch {
		return {};
	}
}

async function run(connection: Db, row: Row, token: string, now: number) {
	const ownerId = String(row.ownerId);
	if (!(await isAccountActive(ownerId))) {
		await erase(connection, row);
		return "dropped" as const;
	}
	const document = buildExportDocument(
		await gatherExport(connection, ownerId, parseAccount(row)),
		configuration().origin,
		new Date(now).toISOString(),
	);
	const stored = await putExportObject(row.$id, JSON.stringify(document));
	try {
		if (!(await isAccountActive(ownerId))) throw new ExportContention();
		await settle(connection, row.$id, token, {
			state: "READY",
			objectKey: stored.objectKey,
			versionId: stored.versionId,
			readyAt: new Date().toISOString(),
			expiresAt: new Date(Date.now() + EXPORT_AVAILABLE_MS).toISOString(),
		});
		return "ready" as const;
	} catch (e) {
		await deleteExportObjects(row.$id);
		throw e;
	}
}

async function purgeExpired(connection: Db, now: number) {
	const found = await connection.db.listRows<Row>({
		databaseId: connection.databaseId,
		tableId: exportTable,
		queries: [
			Query.lessThanEqual("expiresAt", new Date(now).toISOString()),
			Query.limit(10),
		],
		total: false,
	});
	for (const row of found.rows) await erase(connection, row);
	return found.rows.length;
}

type ExportBatch = {
	examined: number;
	ready: number;
	failed: number;
	purged: number;
};

export async function consumeAccountExports(): Promise<ExportBatch> {
	const batch: ExportBatch = { examined: 0, ready: 0, failed: 0, purged: 0 };
	const connection = accountLifecycleConnection();
	const now = Date.now();
	let pending: Row[];
	try {
		batch.purged = await purgeExpired(connection, now);
		pending = (
			await connection.db.listRows<Row>({
				databaseId: connection.databaseId,
				tableId: exportTable,
				queries: [
					Query.equal("state", ["QUEUED", "RUNNING"]),
					Query.orderAsc("requestedAt"),
					Query.limit(10),
				],
				total: false,
			})
		).rows;
	} catch (e) {
		// The export schema is applied on its own; absent, there is no work.
		if (tableMissing(e)) return batch;
		throw e;
	}
	const next = pending.find((row) => exportClaimable(row, now));
	if (!next) return batch;
	batch.examined = 1;
	const token = crypto.randomUUID();
	let claimed: Row;
	try {
		claimed = await claim(connection, next.$id, token);
	} catch (e) {
		if (e instanceof ExportContention || appwriteError(e, 409)) return batch;
		throw e;
	}
	try {
		if ((await run(connection, claimed, token, now)) === "ready")
			batch.ready = 1;
	} catch (e) {
		if (e instanceof ExportContention) return batch;
		const failed = Number(claimed.attempts) >= EXPORT_MAX_ATTEMPTS;
		await settle(
			connection,
			claimed.$id,
			token,
			failed
				? {
						state: "FAILED",
						expiresAt: new Date(Date.now() + failedRetentionMs).toISOString(),
					}
				: { state: "QUEUED" },
		).catch(() => undefined);
		if (failed) batch.failed = 1;
		console.error(
			JSON.stringify({
				accountExport: {
					event: failed ? "failed" : "retry",
					exportId: claimed.$id,
					error: e instanceof Error ? e.name : typeof e,
				},
			}),
		);
	}
	return batch;
}

export async function signedAccountExport(id: string) {
	if (!EXPORT_ID_PATTERN.test(id)) throw new AuthFailure("forbidden");
	const { user } = await identity();
	const row = await optionalRow(accountLifecycleConnection(), exportTable, id);
	const now = Date.now();
	if (
		!row ||
		row.ownerId !== user.$id ||
		exportStatus(row, now).state !== "READY" ||
		typeof row.versionId !== "string" ||
		!row.versionId
	)
		throw new AuthFailure("forbidden");
	const day = String(row.readyAt ?? row.requestedAt).slice(0, 10);
	return signExportDownload(
		id,
		row.versionId,
		`nfe-data-export-${/^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "export"}.json`,
	);
}

// Account deletion: an export still being written is left to finish first,
// so no file can be uploaded after its row is gone.
export async function eraseAccountExports(rows: Row[], now = Date.now()) {
	if (rows.some((row) => row.state === "RUNNING" && leaseLive(row, now)))
		return false;
	for (const row of rows) await deleteExportObjects(row.$id);
	return true;
}
