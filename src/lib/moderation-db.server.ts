import "@tanstack/react-start/server-only";
import { type Models, Permission, Query, Role, TablesDB } from "node-appwrite";
import {
	AuthFailure,
	appwriteDatabaseId,
	client,
	configuration,
	identity,
	roleDB,
	withTransaction,
} from "./auth-context.server";
import { sameRevision } from "./moderation-transaction";

export const adminACL = [Permission.read(Role.label("admin"))];
export function connection(write = false) {
	const reader = "START_APPWRITE_MODERATION_READER_KEY",
		writer = "START_APPWRITE_MODERATION_WRITER_KEY";
	return {
		databaseId: appwriteDatabaseId(),
		db: write
			? roleDB(writer, { distinctFrom: [reader] })
			: roleDB(reader, { distinctFrom: [writer] }),
	};
}
export async function admin() {
	const { viewer } = await identity();
	if (viewer.role !== "admin") throw new AuthFailure("forbidden");
	return viewer;
}
export const get = (tableId: string, rowId: string) => {
	const c = connection();
	return c.db.getRow({ databaseId: c.databaseId, tableId, rowId });
};
export async function visible(postId: string) {
	const c = configuration(),
		databaseId = appwriteDatabaseId();
	const db = new TablesDB(client(c));
	const p = await db.getRow({ databaseId, tableId: "posts", rowId: postId });
	if (p.status !== "PUBLISHED") throw new AuthFailure("forbidden");
	const owner = await db.getRow({
		databaseId,
		tableId: "profiles",
		rowId: String(p.userId),
		queries: [Query.select(["isOnboarded"])],
	});
	if (!owner.isOnboarded) throw new AuthFailure("forbidden");
	return p;
}
export async function atomic<T>(
	run: (db: TablesDB, databaseId: string, transactionId: string) => Promise<T>,
) {
	const { db, databaseId } = connection(true);
	return withTransaction(db, (transactionId) =>
		run(db, databaseId, transactionId),
	);
}
export async function anchor(
	db: TablesDB,
	databaseId: string,
	tx: string,
	p: Models.DefaultRow,
) {
	// No unrelated business fields/dates change. This shared parent write makes concurrent
	// interaction, lifecycle and moderation transactions contend at commit.
	await db.updateRow({
		databaseId,
		tableId: "posts",
		rowId: p.$id,
		data: { status: p.status },
		transactionId: tx,
	});
	const now = await get("posts", p.$id);
	if (!sameRevision(p, now)) throw new AuthFailure("forbidden");
}
