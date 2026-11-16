import { fenceAccounts } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { type Models, Permission, Role, TablesDB } from "node-appwrite";
import {
	AuthFailure,
	appwriteDatabaseId,
	identity,
	isAppwrite,
	roleDB,
	withTransaction,
} from "./auth-context.server";
import type { UploadAsset } from "./media-contract";
import { acceptsOperationResult } from "./media-policy";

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
export async function transaction<T>(
	run: (db: TablesDB, transactionId: string) => Promise<T>,
) {
	const db = mediaDB(true);
	return withTransaction(db, (transactionId) => run(db, transactionId));
}
export function uploadDTO(
	a: Models.DefaultRow,
	parts: UploadAsset["parts"] = [],
): UploadAsset {
	return {
		id: a.$id,
		kind: a.kind,
		state: a.state,
		byteSize: a.byteSize,
		sha256: a.sha256,
		partBytes: 5 * 1024 ** 2,
		parts,
	};
}
export async function claim(
	id: string,
	ownerId: string,
	target: string,
	allowed: string[],
) {
	return transaction(async (db, tx) => {
		await fenceAccounts(tx, [ownerId]);
		const a = await row(db, assetTable, id, tx);
		assertOwner(a, ownerId);
		if (
			!allowed.includes(a.state) ||
			(a.leaseUntil && Date.parse(a.leaseUntil) > Date.now())
		)
			throw new AuthFailure("forbidden");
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
export async function fencedPatch(
	id: string,
	ownerId: string,
	expectedState: string,
	token: string,
	data: Record<string, unknown>,
) {
	return transaction(async (db, tx) => {
		await fenceAccounts(tx, [ownerId]);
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
