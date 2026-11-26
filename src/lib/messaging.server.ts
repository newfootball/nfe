import "@tanstack/react-start/server-only";
import { type Models, Permission, Query, Role, TablesDB } from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import {
	identity,
	isAppwrite,
	mutation,
	withTransaction,
} from "./auth-context.server";
import { foldSearch } from "./feed-input";
import {
	type ConversationPage,
	type MessagePage,
	messageDTO,
	messageEvent,
} from "./messaging-contract";
import {
	allowed,
	boundary,
	byId,
	conversationId,
	databaseId,
	Failure,
	fields,
	hash,
	list,
	optional,
	pageQueries,
	pairQueries,
	ref,
	retryConflicts,
	writer,
} from "./messaging-db.server";
import {
	type MessagePageInput,
	messageCursor,
	type SendMessageInput,
} from "./messaging-input";
import { messageNotification } from "./notification-contract";
import { stageNotification } from "./notification-staging.server";
import type { Validated } from "./profile-input";
import { blockedAmong } from "./safety.server";

export function readMessages(input: Validated<MessagePageInput>) {
	return boundary(async (): Promise<MessagePage> => {
		const { viewer, sessionClient } = await identity();
		if (!input.valid || !input.data.peerId || input.data.q)
			throw new Failure("invalid");
		const v = input.data,
			db = new TablesDB(sessionClient);
		if ((await blockedAmong(viewer.id, [v.peerId as string])).size)
			throw new Failure("forbidden");
		const result = await list(db, "messages", [
			pairQueries(viewer.id, v.peerId as string),
			...pageQueries(v, viewer.id, "createdAt"),
			Query.select(fields),
		]);
		const messages = result.rows
				.slice(0, v.limit)
				.map((r) => messageDTO(r, viewer.id)),
			last = messages.at(-1);
		return {
			ownerId: viewer.id,
			messages,
			nextCursor:
				result.rows.length > v.limit && last
					? messageCursor(v, viewer.id, last.createdAt, last.id)
					: null,
		};
	});
}
export function readConversations(input: Validated<MessagePageInput>) {
	return boundary(async (): Promise<ConversationPage> => {
		const { viewer, sessionClient } = await identity();
		if (!input.valid || input.data.peerId || input.data.q)
			throw new Failure("invalid");
		const v = input.data,
			db = new TablesDB(sessionClient);
		const result = await list(db, "message_conversations", [
			Query.or([
				Query.equal("participantA", viewer.id),
				Query.equal("participantB", viewer.id),
			]),
			...pageQueries(v, viewer.id, "latestAt"),
		]);
		const page = result.rows.slice(0, v.limit);
		const other = (row: Models.DefaultRow) => {
			if (row.participantA !== viewer.id && row.participantB !== viewer.id)
				throw new Failure("forbidden");
			return String(
				row.participantA === viewer.id ? row.participantB : row.participantA,
			);
		};
		// Conversations with a blocked or blocking account are hidden, not deleted.
		const hidden = await blockedAmong(viewer.id, page.map(other));
		const rows = page.filter((row) => !hidden.has(other(row))),
			peers = rows.map(other);
		const [latest, profiles, unread] = await Promise.all([
			byId(
				db,
				"messages",
				rows.map((row) => String(row.latestId)),
				[Query.select(fields)],
			),
			// Historical conversations remain readable even if a peer stops onboarding.
			byId(db, "profiles", peers),
			Promise.all(
				[...new Set(peers)].map(async (peerId) => {
					const count = await db.listRows({
						databaseId: databaseId(),
						tableId: "messages",
						queries: [
							Query.equal("fromUserId", peerId),
							Query.equal("toUserId", viewer.id),
							Query.isNull("readAt"),
							Query.select(["$id"]),
							Query.limit(1),
						],
						total: true,
					});
					return [peerId, count.total] as const;
				}),
			).then((entries) => new Map(entries)),
		]);
		const conversations = rows.map((row, index) => {
			const peerId = peers[index] as string,
				message = latest.get(String(row.latestId)),
				profile = profiles.get(peerId);
			if (!message) throw new Failure("unavailable");
			return {
				id: row.$id,
				peer: {
					id: peerId,
					name: profile?.name ?? null,
					image: profile?.image ?? null,
				},
				latest: messageDTO(message, viewer.id),
				unread: unread.get(peerId) ?? 0,
			};
		});
		const last = page.at(-1);
		return {
			ownerId: viewer.id,
			conversations,
			nextCursor:
				result.rows.length > v.limit && last
					? messageCursor(v, viewer.id, String(last.latestAt), last.$id)
					: null,
		};
	});
}
export function searchMessagePeers(input: Validated<{ q: string }>) {
	return boundary(async () => {
		const { viewer, sessionClient } = await identity();
		if (!input.valid) throw new Failure("invalid");
		const db = new TablesDB(sessionClient);
		const result = await list(db, "profiles", [
			Query.equal("isOnboarded", true),
			Query.contains("nameFolded", foldSearch(input.data.q)),
			Query.orderAsc("nameFolded"),
			Query.orderAsc("$id"),
			Query.limit(10),
			Query.select(["$id", "name", "image"]),
		]);
		const hidden = await blockedAmong(
			viewer.id,
			result.rows.map((r) => r.$id),
		);
		return {
			ownerId: viewer.id,
			peers: result.rows
				.filter((r) => r.$id !== viewer.id && !hidden.has(r.$id))
				.map((r) => ({
					id: r.$id,
					name: r.name as string | null,
					image: r.image as string | null,
				})),
		};
	});
}
function sameReplay(
	row: Models.DefaultRow,
	v: SendMessageInput,
	actor: string,
) {
	const message = messageDTO(row, actor);
	if (
		message.fromUserId !== actor ||
		message.toUserId !== v.toUserId ||
		message.content !== v.content
	)
		throw new Failure("conflict");
	return { ownerId: actor, message, event: messageEvent(message) };
}
export function sendPrivateMessage(input: Validated<SendMessageInput>) {
	return boundary(async () => {
		mutation();
		const { viewer, sessionClient } = await identity();
		if (!input.valid) throw new Failure("invalid");
		const v = input.data,
			db = new TablesDB(sessionClient),
			write = writer();
		const id = hash("message", viewer.id, v.requestId),
			conversation = conversationId(viewer.id, v.toUserId);
		// Replays never consume quota or reset read state, even across window boundaries.
		const replay = await optional(db, "messages", id);
		if (replay) return sameReplay(replay, v, viewer.id);
		await allowed(db, viewer.id, v.toUserId);
		for (let attempt = 0; attempt < 4; attempt++) {
			const existing = await optional(db, "messages", id);
			if (existing) return sameReplay(existing, v, viewer.id);
			const window = Math.floor(Date.now() / 60_000),
				quotaId = hash("quota", viewer.id, String(window));
			const [quota, previous] = await Promise.all([
				optional(write, "message_limits", quotaId),
				optional(db, "message_conversations", conversation),
			]);
			if (quota && Number(quota.count) >= 20) throw new Failure("rateLimited");
			try {
				return await withTransaction(write, async (transactionId) => {
					await fenceAccounts(transactionId, [viewer.id, v.toUserId]);
					const quotaData = {
						senderId: viewer.id,
						window,
						count: Number(quota?.count ?? 0) + 1,
					};
					if (quota)
						await write.updateRow({
							...ref("message_limits", quotaId),
							data: quotaData,
							transactionId,
						});
					else
						await write.createRow({
							...ref("message_limits", quotaId),
							data: quotaData,
							permissions: [],
							transactionId,
						});
					// Anchor write BEFORE live recheck; commit conflicts cover later writers.
					const liveQuota = await optional(write, "message_limits", quotaId);
					if (Number(liveQuota?.count ?? 0) !== Number(quota?.count ?? 0))
						throw new Failure("conflict");
					const at = new Date(
						Math.max(
							Date.now(),
							Date.parse(String(previous?.latestAt ?? "1970-01-01")) + 1,
						),
					).toISOString();
					const permissions = [
						Permission.read(Role.user(viewer.id)),
						Permission.read(Role.user(v.toUserId)),
					];
					const row = await write.createRow({
						...ref("messages", id),
						data: {
							fromUserId: viewer.id,
							toUserId: v.toUserId,
							content: v.content,
							readAt: null,
							createdAt: at,
							updatedAt: at,
						},
						permissions,
						transactionId,
					});
					const [participantA, participantB] = [viewer.id, v.toUserId].sort();
					const data = {
						participantA,
						participantB,
						latestAt: at,
						latestId: id,
					};
					if (previous)
						await write.updateRow({
							...ref("message_conversations", conversation),
							data,
							transactionId,
						});
					else
						await write.createRow({
							...ref("message_conversations", conversation),
							data,
							permissions,
							transactionId,
						});
					const live = await optional(
						db,
						"message_conversations",
						conversation,
					);
					if (live?.latestId !== previous?.latestId)
						throw new Failure("conflict");
					const response = sameReplay(row, v, viewer.id);
					await stageNotification(
						transactionId,
						messageNotification(response.event),
					);
					return response;
				});
			} catch (e) {
				if (
					isAppwrite(e, 409) ||
					(e instanceof Failure && e.reason === "conflict")
				)
					continue;
				throw e;
			}
		}
		const replayAfterRace = await optional(db, "messages", id);
		if (replayAfterRace) return sameReplay(replayAfterRace, v, viewer.id);
		throw new Failure("conflict");
	});
}
export function markMessagesRead(input: Validated<{ ids: string[] }>) {
	return boundary(async () => {
		mutation();
		const { viewer, sessionClient } = await identity();
		if (!input.valid) throw new Failure("invalid");
		const db = new TablesDB(sessionClient),
			write = writer(),
			ids = [...new Set(input.data.ids)];
		// Each attempt re-reads the rows, so a retry after a concurrent commit skips rows already read.
		return retryConflicts(async () => {
			// Validate ALL rows before starting any write; sender/admin cannot mark someone else's inbox.
			const rows = await Promise.all(
				ids.map(async (id) => {
					const row = await optional(db, "messages", id);
					if (!row || row.toUserId !== viewer.id)
						throw new Failure("forbidden");
					return row;
				}),
			);
			await withTransaction(write, async (transactionId) => {
				await fenceAccounts(transactionId, [
					viewer.id,
					...rows.map((row) => String(row.fromUserId)),
				]);
				for (const row of rows)
					if (!row.readAt)
						await write.updateRow({
							...ref("messages", row.$id),
							data: { readAt: new Date().toISOString() },
							transactionId,
						});
			});
			return { ownerId: viewer.id, ids: rows.map((r) => r.$id) };
		});
	});
}
