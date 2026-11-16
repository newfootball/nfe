import "@tanstack/react-start/server-only";
import { getCookie } from "@tanstack/react-start/server";
import { type Models, Query, TablesDB } from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	appwriteDatabaseId,
	boundary,
	client,
	configuration,
	identity,
	isAppwrite,
	roleDB,
	withTransaction,
} from "./auth-context.server";
import {
	InteractionRevisionConflict,
	retryInteraction,
} from "./interactions-concurrency";
import type {
	InteractionEvent,
	InteractionState,
} from "./interactions-contract";

export function retryable(error: unknown) {
	return error instanceof InteractionRevisionConflict || isAppwrite(error, 409);
}
export function retryBoundary<T>(run: () => Promise<T>) {
	return boundary(() => retryInteraction(run, retryable));
}
export function connection() {
	const databaseId = appwriteDatabaseId();
	return {
		databaseId,
		publicDB: new TablesDB(client(configuration())),
		reader: () => roleDB("START_APPWRITE_FEED_READER_KEY"),
		writer: () => roleDB("START_APPWRITE_INTERACTION_WRITER_KEY"),
	};
}
export async function optionalIdentity() {
	if (!getCookie(configuration().cookie.name)) return null;
	try {
		return (await identity()).viewer;
	} catch (e) {
		if (e instanceof AuthFailure && e.reason === "unauthorized") return null;
		throw e;
	}
}
// Always keyless: even admin and owner sessions cannot turn a private post into a public interaction target.
export async function visible(id: string) {
	const c = connection();
	try {
		const row = await c.publicDB.getRow({
			databaseId: c.databaseId,
			tableId: "posts",
			rowId: id,
			queries: [Query.select(["$id", "$updatedAt", "userId", "status"])],
		});
		if (row.status !== "PUBLISHED") throw new AuthFailure("forbidden");
		const author = await c.publicDB.getRow({
			databaseId: c.databaseId,
			tableId: "profiles",
			rowId: String(row.userId),
			queries: [Query.select(["$id", "isOnboarded"])],
		});
		if (!author.isOnboarded) throw new AuthFailure("forbidden");
		return row;
	} catch (e) {
		if (isAppwrite(e, 401, 403, 404)) throw new AuthFailure("forbidden");
		throw e;
	}
}
export async function edge(
	db: TablesDB,
	tableId: string,
	postId: string,
	userId: string,
) {
	const c = connection();
	const r = await db.listRows({
		databaseId: c.databaseId,
		tableId,
		queries: [
			Query.equal("postId", postId),
			Query.equal("userId", userId),
			Query.select(["$id", "userId", "postId"]),
			Query.limit(1),
		],
		total: false,
	});
	return r.rows[0] ?? null;
}
export async function snapshotOnce(
	id: string,
	viewerId: string | null,
): Promise<InteractionState> {
	const before = await visible(id),
		c = connection(),
		db = c.reader();
	const count = async (tableId: string) =>
		(
			await db.listRows({
				databaseId: c.databaseId,
				tableId,
				queries: [
					Query.equal("postId", id),
					Query.select(["$id"]),
					Query.limit(1),
				],
				total: true,
			})
		).total;
	const [likes, comments, like, favorite] = await Promise.all([
		count("likes"),
		count("comments"),
		viewerId ? edge(db, "likes", id, viewerId) : null,
		viewerId ? edge(db, "favorites", id, viewerId) : null,
	]);
	const after = await visible(id);
	if (before.userId !== after.userId) throw new AuthFailure("forbidden");
	if (before.$updatedAt !== after.$updatedAt)
		throw new InteractionRevisionConflict();
	return {
		postId: id,
		viewerId,
		liked: !!like,
		favorited: !!favorite,
		likes,
		comments,
	};
}
export function snapshot(id: string, viewerId: string | null) {
	return retryInteraction(() => snapshotOnce(id, viewerId), retryable);
}
export async function atomic<T>(
	post: Models.DefaultRow,
	actorId: string,
	run: (db: TablesDB, transactionId: string) => Promise<T>,
	additionalIds: readonly string[] = [],
) {
	const c = connection(),
		db = c.writer();
	return withTransaction(db, async (transactionId) => {
		await fenceAccounts(transactionId, [
			actorId,
			String(post.userId),
			...additionalIds,
		]);
		await db.updateRow({
			databaseId: c.databaseId,
			tableId: "posts",
			rowId: post.$id,
			data: { status: "PUBLISHED" },
			transactionId,
		});
		const current = await visible(post.$id);
		if (current.userId !== post.userId) throw new AuthFailure("forbidden");
		if (current.$updatedAt !== post.$updatedAt)
			throw new InteractionRevisionConflict();
		return run(db, transactionId);
	});
}
export function event(
	type: InteractionEvent["type"],
	actorId: string,
	post: Models.DefaultRow,
	entityId: string,
	occurredAt: string,
): InteractionEvent {
	return {
		version: 1,
		type,
		eventId: `${type}:${entityId}`,
		actorId,
		recipientId: type.startsWith("FAVORITE") ? actorId : String(post.userId),
		postId: post.$id,
		entityId,
		occurredAt,
	};
}
