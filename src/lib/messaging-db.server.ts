import "@tanstack/react-start/server-only";
import { createHash } from "node:crypto";
import { type Models, Query, type TablesDB } from "node-appwrite";
import {
	appwriteDatabaseId,
	boundary as guard,
	isAppwrite,
	roleDB,
	viewerReason,
} from "./auth-context.server";
import type {
	MessagePeer,
	MessagingError,
	MessagingResult,
} from "./messaging-contract";
import { type MessagePageInput, parseMessageCursor } from "./messaging-input";
import { blockedAmong } from "./safety.server";

export const fields = [
	"$id",
	"fromUserId",
	"toUserId",
	"content",
	"readAt",
	"createdAt",
	"updatedAt",
];
export class Failure extends Error {
	constructor(readonly reason: MessagingError) {
		super(reason);
	}
}
// "unavailable" is left unmapped so the guard logs its cause (a missing role
// key, a half-migrated table) before answering "unavailable" all the same.
export const messagingReason = (e: unknown) => {
	const reason = e instanceof Failure ? e.reason : viewerReason(e);
	return reason === "unavailable" ? undefined : reason;
};
export const boundary = <T>(
	run: () => Promise<T>,
): Promise<MessagingResult<T>> =>
	guard(run, { module: "messaging", mapError: messagingReason });
// Idempotent writes retry optimistic-transaction conflicts a bounded number of times.
export async function retryConflicts<T>(
	run: () => Promise<T>,
	attempts = 3,
	delayMs = 25,
): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await run();
		} catch (e) {
			const conflict =
				isAppwrite(e, 409) || (e instanceof Failure && e.reason === "conflict");
			if (!conflict || attempt >= attempts) throw e;
			await new Promise((r) => setTimeout(r, delayMs * attempt));
		}
	}
}
export const databaseId = appwriteDatabaseId;
export const writer = () =>
	roleDB("START_APPWRITE_MESSAGING_WRITER_KEY", {
		distinctFrom: [
			"START_APPWRITE_PROFILE_WRITER_KEY",
			"START_APPWRITE_FEED_READER_KEY",
			"START_APPWRITE_FOLLOW_WRITER_KEY",
			"START_APPWRITE_POST_TEXT_WRITER_KEY",
		],
	});
export function ref(tableId: string, rowId: string) {
	return { databaseId: databaseId(), tableId, rowId };
}
export async function optional(db: TablesDB, tableId: string, rowId: string) {
	try {
		return await db.getRow(ref(tableId, rowId));
	} catch (e) {
		if (isAppwrite(e, 401, 403, 404)) return null;
		throw e;
	}
}
export async function byId(
	db: TablesDB,
	tableId: string,
	ids: string[],
	queries: string[] = [],
) {
	const unique = [...new Set(ids)],
		rows = new Map<string, Models.DefaultRow>();
	if (!unique.length) return rows;
	try {
		const result = await list(db, tableId, [
			Query.equal("$id", unique),
			Query.limit(unique.length),
			...queries,
		]);
		for (const row of result.rows) rows.set(row.$id, row);
	} catch (e) {
		if (!isAppwrite(e, 401, 403, 404)) throw e;
	}
	return rows;
}
export function hash(...values: string[]) {
	return createHash("sha256")
		.update(JSON.stringify(values))
		.digest("hex")
		.slice(0, 36);
}
export function conversationId(a: string, b: string) {
	return hash("conversation", ...[a, b].sort());
}
export const clearId = (ownerId: string, peerId: string) =>
	hash("clear", ownerId, peerId);
// Before message-clears-v1 is applied no conversation can be cleared.
export async function clearsAmong(
	db: TablesDB,
	ownerId: string,
	peers: string[],
) {
	const rows = await byId(
		db,
		"message_clears",
		peers.map((id) => clearId(ownerId, id)),
	);
	return new Map(
		[...rows.values()].map((row) => [
			String(row.peerId),
			new Date(String(row.clearedAt)).toISOString(),
		]),
	);
}
async function peer(db: TablesDB, id: string): Promise<MessagePeer> {
	const row = await optional(db, "profiles", id);
	if (!row || !row.isOnboarded) throw new Failure("forbidden");
	return { id, name: row.name, image: row.image };
}
export function pairQueries(a: string, b: string) {
	return Query.or([
		Query.and([Query.equal("fromUserId", a), Query.equal("toUserId", b)]),
		Query.and([Query.equal("fromUserId", b), Query.equal("toUserId", a)]),
	]);
}
export async function list(db: TablesDB, tableId: string, queries: string[]) {
	return db.listRows({
		databaseId: databaseId(),
		tableId,
		queries,
		total: false,
	});
}
export async function allowed(db: TablesDB, actor: string, target: string) {
	if (actor === target) throw new Failure("forbidden");
	await Promise.all([peer(db, actor), peer(db, target)]);
	// A block in either direction closes the conversation, prior messages included.
	if ((await blockedAmong(actor, [target])).size)
		throw new Failure("forbidden");
	const prior = await list(db, "messages", [
		pairQueries(actor, target),
		Query.select(["$id"]),
		Query.limit(1),
	]);
	if (prior.rows.length) return;
	const follows = await list(db, "follows", [
		Query.or([
			Query.and([
				Query.equal("followerId", actor),
				Query.equal("followingId", target),
			]),
			Query.and([
				Query.equal("followerId", target),
				Query.equal("followingId", actor),
			]),
		]),
		Query.limit(1),
		Query.select(["$id"]),
	]);
	if (!follows.rows.length) throw new Failure("forbidden");
}
export function pageQueries(
	input: MessagePageInput,
	owner: string,
	dateField: string,
) {
	let cursor: ReturnType<typeof parseMessageCursor>;
	try {
		cursor = parseMessageCursor(input, owner);
	} catch {
		throw new Failure("invalid");
	}
	const queries = [
		Query.orderDesc(dateField),
		Query.orderDesc("$id"),
		Query.limit(input.limit + 1),
	];
	if (cursor)
		queries.push(
			Query.or([
				Query.lessThan(dateField, cursor.time),
				Query.and([
					Query.equal(dateField, cursor.time),
					Query.lessThan("$id", cursor.id),
				]),
			]),
		);
	return queries;
}
