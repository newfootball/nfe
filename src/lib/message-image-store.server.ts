import "@tanstack/react-start/server-only";
import { type Models, Query, type TablesDB } from "node-appwrite";
import { isAppwrite } from "./auth-context.server";
import { discardPatch } from "./media-policy";

export const imageTable = "message_images";
type ImageDb = Pick<
	TablesDB,
	"getRow" | "listRows" | "updateRow" | "deleteRow"
>;
type Scope = { db: ImageDb; databaseId: string; transactionId?: string };
// Before message-images-v1 is applied no message carries an image.
export async function messageImageRow(s: Scope, messageId: string) {
	try {
		return await s.db.getRow<Models.DefaultRow>({
			databaseId: s.databaseId,
			tableId: imageTable,
			rowId: messageId,
			transactionId: s.transactionId,
		});
	} catch (e) {
		if (isAppwrite(e, 404)) return null;
		throw e;
	}
}
// An image named by an open report is evidence: it outlives its message until
// a moderator decides.
export async function pendingReportOn(
	s: Scope,
	messageId: string,
	exceptId?: string,
) {
	try {
		const { rows } = await s.db.listRows({
			databaseId: s.databaseId,
			tableId: "content_reports",
			queries: [
				Query.equal("targetType", "MESSAGE"),
				Query.equal("targetId", messageId),
				Query.equal("status", "PENDING"),
				Query.select(["$id"]),
				Query.limit(2),
			],
			total: false,
		});
		return rows.some((row) => row.$id !== exceptId);
	} catch (e) {
		if (isAppwrite(e, 404)) return false;
		throw e;
	}
}
type StoredAsset = Models.Row & {
	kind: string;
	state: string;
	uploadId?: string | null;
	versionId?: string | null;
};
// Queues the stored file for the media purge; the caller removes the link in
// the same transaction.
export async function discardImageAsset(
	s: Scope & { transactionId: string },
	assetId: string,
) {
	const ref = {
		databaseId: s.databaseId,
		tableId: "media_assets",
		rowId: assetId,
		transactionId: s.transactionId,
	};
	let asset: StoredAsset;
	try {
		asset = await s.db.getRow<StoredAsset>(ref);
	} catch (e) {
		if (isAppwrite(e, 404)) return;
		throw e;
	}
	if (asset.kind !== "message" || asset.state !== "ATTACHED") return;
	await s.db.updateRow({
		...ref,
		data: { ...discardPatch(asset), updatedAt: new Date().toISOString() },
	});
}
export async function releaseMessageImage(
	s: Scope & { transactionId: string },
	link: Models.DefaultRow,
) {
	const assetId = String(link.assetId);
	await discardImageAsset(s, assetId);
	await s.db.deleteRow({
		databaseId: s.databaseId,
		tableId: imageTable,
		rowId: link.$id,
		transactionId: s.transactionId,
	});
	return assetId;
}
