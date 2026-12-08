import { fenceAccounts } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { type Models, Permission, Query, Role, TablesDB } from "node-appwrite";
import {
	AuthFailure,
	appwriteDatabaseId,
	identity,
	isAppwrite,
	roleDB,
	withTransaction,
} from "./auth-context.server";
import type { UploadAsset } from "./media-contract";
import {
	ABANDONED_AFTER_MS,
	acceptsOperationResult,
	MediaRetryError,
	namedByPost,
	uploadIdentity,
} from "./media-policy";

export const assetTable = "media_assets";
export const databaseId = appwriteDatabaseId;
export function mediaDB(write = false) {
	const reader = "START_APPWRITE_MEDIA_READER_KEY",
		writer = "START_APPWRITE_MEDIA_WRITER_KEY";
	return roleDB(write ? writer : reader, {
		distinctFrom: [
			"START_APPWRITE_PROFILE_WRITER_KEY",
			write ? reader : writer,
		],
	});
}
export const privateACL = (id: string) => [Permission.read(Role.user(id))];
export const publicACL = [Permission.read(Role.any())];
export async function row(
	db: TablesDB,
	tableId: string,
	rowId: string,
	transactionId?: string,
) {
	return db.getRow({ databaseId: databaseId(), tableId, rowId, transactionId });
}
export async function maybeRow(db: TablesDB, tableId: string, rowId: string) {
	try {
		return await row(db, tableId, rowId);
	} catch (e) {
		if (isAppwrite(e, 404)) return null;
		throw e;
	}
}
export async function mediaSelf() {
	const context = await identity();
	const p = await maybeRow(
		new TablesDB(context.sessionClient),
		"profiles",
		context.viewer.id,
	);
	if (!p?.isOnboarded) throw new AuthFailure("forbidden");
	return { ownerId: context.viewer.id, profile: p };
}
export function assertOwner(asset: Models.DefaultRow, ownerId: string) {
	if (asset.ownerId !== ownerId) throw new AuthFailure("forbidden");
}
export async function ownAsset(id: string, ownerId: string, db = mediaDB()) {
	const a = await row(db, assetTable, id);
	assertOwner(a, ownerId);
	return a;
}
export async function patch(
	db: TablesDB,
	id: string,
	data: Record<string, unknown>,
	transactionId?: string,
) {
	return db.updateRow({
		databaseId: databaseId(),
		tableId: assetTable,
		rowId: id,
		data: { ...data, updatedAt: new Date().toISOString() },
		transactionId,
	});
}
// The database and account fence a media transaction runs against; tests inject both.
export type MediaIO = {
	db: TablesDB;
	fence: (transactionId: string, ids: readonly string[]) => Promise<void>;
	pause: (ms: number) => Promise<void>;
};
const liveIO = (): MediaIO => ({
	db: mediaDB(true),
	fence: fenceAccounts,
	pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
const CONTENTION_ATTEMPTS = 5;
// Every fenced transaction of one account writes its anchor row, so two concurrent ones
// (a video and its thumbnail) always collide. The loser committed nothing and is replayed.
export async function transactionWith<T>(
	io: Pick<MediaIO, "db" | "pause">,
	run: (db: TablesDB, transactionId: string) => Promise<T>,
) {
	for (let attempt = 1; ; attempt++) {
		try {
			return await withTransaction(io.db, (transactionId) =>
				run(io.db, transactionId),
			);
		} catch (e) {
			if (
				!isAppwrite(e, 409) ||
				!["transaction_conflict", "account_anchor_conflict"].includes(e.type)
			)
				throw e;
			if (attempt >= CONTENTION_ATTEMPTS) {
				console.error(
					JSON.stringify({ event: "media_contention_exhausted", type: e.type }),
				);
				throw new MediaRetryError("busy");
			}
			await io.pause(20 * attempt + Math.random() * 30);
		}
	}
}
export function transaction<T>(
	run: (db: TablesDB, transactionId: string) => Promise<T>,
) {
	return transactionWith(liveIO(), run);
}
export function uploadDTO(
	a: Models.DefaultRow,
	parts: UploadAsset["parts"] = [],
): UploadAsset {
	return {
		id: a.$id,
		kind: a.kind,
		state: a.state,
		...uploadIdentity(a),
		partBytes: 5 * 1024 ** 2,
		parts,
	};
}
export async function claimWith(
	io: MediaIO,
	id: string,
	ownerId: string,
	target: string,
	allowed: string[],
) {
	return transactionWith(io, async (db, tx) => {
		await io.fence(tx, [ownerId]);
		const a = await row(db, assetTable, id, tx);
		assertOwner(a, ownerId);
		if (!allowed.includes(a.state)) throw new AuthFailure("forbidden");
		// Another request of this owner holds the asset; it is free again once that one ends.
		if (a.leaseUntil && Date.parse(a.leaseUntil) > Date.now())
			throw new MediaRetryError("busy");
		const token = crypto.randomUUID();
		await patch(
			db,
			id,
			{
				state: target,
				leaseUntil: new Date(Date.now() + 600_000).toISOString(),
				metadataJson: JSON.stringify({ operationToken: token }),
			},
			tx,
		);
		return { asset: a, token };
	});
}
export function claim(
	id: string,
	ownerId: string,
	target: string,
	allowed: string[],
) {
	return claimWith(liveIO(), id, ownerId, target, allowed);
}
export async function fencedPatchWith(
	io: MediaIO,
	id: string,
	ownerId: string,
	expectedState: string,
	token: string,
	data: Record<string, unknown>,
) {
	return transactionWith(io, async (db, tx) => {
		await io.fence(tx, [ownerId]);
		const a = await row(db, assetTable, id, tx);
		assertOwner(a, ownerId);
		if (
			!acceptsOperationResult(
				{
					state: a.state,
					leaseUntil: a.leaseUntil,
					metadataJson: a.metadataJson,
				},
				expectedState,
				token,
				Date.now(),
			)
		)
			throw new AuthFailure("forbidden");
		return patch(db, id, data, tx);
	});
}
export function fencedPatch(
	id: string,
	ownerId: string,
	expectedState: string,
	token: string,
	data: Record<string, unknown>,
) {
	return fencedPatchWith(liveIO(), id, ownerId, expectedState, token, data);
}
// Runs one leased step. A failure frees the lease so the next attempt can claim at once.
export async function leasedWith<T>(
	io: MediaIO,
	id: string,
	ownerId: string,
	target: string,
	allowed: string[],
	run: (claimed: { asset: Models.DefaultRow; token: string }) => Promise<T>,
) {
	const claimed = await claimWith(io, id, ownerId, target, allowed);
	try {
		return await run(claimed);
	} catch (e) {
		// A superseding claim owns the row by then; a stale worker cannot clear its lease.
		await fencedPatchWith(io, id, ownerId, target, claimed.token, {
			leaseUntil: null,
		}).catch(() => {});
		throw e;
	}
}
export function leased<T>(
	id: string,
	ownerId: string,
	target: string,
	allowed: string[],
	run: (claimed: { asset: Models.DefaultRow; token: string }) => Promise<T>,
) {
	return leasedWith(liveIO(), id, ownerId, target, allowed, run);
}
// The owner's own cancel, fenced on the account like every request that publishes an
// asset or makes it the profile image: one of two racing transactions replays and sees
// what the other committed, so an attached asset is never cancelled. Media a post names
// is refused in every state: an imported original must stay REJECTED beside its delivery.
// The asset is returned as it was read, for the purge that follows.
export async function discardOwnWith(io: MediaIO, id: string, ownerId: string) {
	return transactionWith(io, async (db, tx) => {
		await io.fence(tx, [ownerId]);
		const a = await row(db, assetTable, id, tx);
		assertOwner(a, ownerId);
		if (
			!["ALLOCATED", "UPLOADING", "READY", "REJECTED", "CANCELLED"].includes(
				a.state,
			) ||
			namedByPost({ kind: a.kind, postId: a.postId })
		)
			throw new AuthFailure("forbidden");
		await patch(
			db,
			id,
			{ state: "CANCELLED", leaseUntil: null, metadataJson: null },
			tx,
		);
		return a;
	});
}
export function discardOwn(id: string, ownerId: string) {
	return discardOwnWith(liveIO(), id, ownerId);
}
// Unattached assets count toward the owner's limit until they are abandoned.
export function activeAssetQueries(ownerId: string, now = Date.now()) {
	return [
		Query.equal("ownerId", ownerId),
		Query.equal("state", [
			"ALLOCATED",
			"INITIALIZING",
			"UPLOADING",
			"FINALIZING",
			"READY",
		]),
		Query.greaterThan(
			"updatedAt",
			new Date(now - ABANDONED_AFTER_MS).toISOString(),
		),
		Query.limit(20),
	];
}
