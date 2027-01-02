import "@tanstack/react-start/server-only";
import { type Models, Query, type TablesDB } from "node-appwrite";
import { requireActiveAccount } from "./account-lifecycle-anchor.server";
import { AuthFailure, identity, isAppwrite } from "./auth-context.server";
import { databaseId, mediaDB } from "./media-db.server";
import { isAdult } from "./message-image-policy";
import { imageTable, pendingReportOn } from "./message-image-store.server";
import { byId, clearsAmong, list, optional } from "./messaging-db.server";
import { admin } from "./moderation-db.server";
import { blockedAmong } from "./safety.server";

async function adultsOnly(db: TablesDB, a: string, b: string) {
	const rows = await byId(db, "private_profiles", [a, b]);
	return [a, b].every((id) => isAdult(rows.get(id)?.birthday));
}
// Whether these two accounts may exchange images: the schema is applied and
// both stated a birth date that makes them adults.
export async function imagesBetween(db: TablesDB, a: string, b: string) {
	try {
		await list(db, imageTable, [Query.select(["$id"]), Query.limit(1)]);
	} catch (e) {
		if (isAppwrite(e, 404)) return false;
		throw e;
	}
	return adultsOnly(db, a, b);
}
async function participantMayRead(
	db: TablesDB,
	link: Models.DefaultRow,
	viewerId: string,
) {
	const from = String(link.fromUserId),
		to = String(link.toUserId);
	if (viewerId !== from && viewerId !== to) return false;
	const peerId = viewerId === from ? to : from;
	const [message, blocked, clears, adults] = await Promise.all([
		optional(db, "messages", link.$id),
		blockedAmong(viewerId, [peerId]),
		clearsAmong(db, viewerId, [peerId]),
		adultsOnly(db, from, to),
		requireActiveAccount(from),
		requireActiveAccount(to),
	]);
	const cleared = clears.get(peerId);
	return (
		message !== null &&
		message.fromUserId === from &&
		message.toUserId === to &&
		!blocked.size &&
		adults &&
		(!cleared || Date.parse(String(message.createdAt)) > Date.parse(cleared))
	);
}
export async function requireMessageImageReader(assetId: string) {
	const db = mediaDB(),
		{ viewer } = await identity();
	const link = (
		await list(db, imageTable, [
			Query.equal("assetId", assetId),
			Query.limit(1),
		])
	).rows[0];
	if (!link) throw new AuthFailure("forbidden");
	if (viewer.id === link.fromUserId || viewer.id === link.toUserId) {
		if (await participantMayRead(db, link, viewer.id)) return;
		throw new AuthFailure("forbidden");
	}
	// Administrators open an image only while a report on its message is open.
	await admin();
	if (!(await pendingReportOn({ db, databaseId: databaseId() }, link.$id)))
		throw new AuthFailure("forbidden");
}
