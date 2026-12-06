import "@tanstack/react-start/server-only";
import { ID, Permission, Query, Role, TablesDB } from "node-appwrite";
import {
	AuthFailure,
	boundary,
	identity,
	isAppwrite,
	mutation,
} from "./auth-context.server";
import { readPost } from "./feed.server";
import type {
	InteractionChange,
	InteractionEvent,
	SavedPage,
} from "./interactions-contract";
import {
	atomic,
	connection,
	edge,
	event,
	optionalIdentity,
	retryBoundary,
	snapshot,
	visible,
} from "./interactions-db.server";
import type { PairInput, SavedInput } from "./interactions-input";
import {
	interactionCursor,
	parseInteractionCursor,
} from "./interactions-input";
import { stageNotification } from "./notification-staging.server";
import type { Validated } from "./profile-input";

export function readInteractionState(input: Validated<{ id: string }>) {
	return boundary(async () => {
		if (!input.valid) throw new AuthFailure("invalid");
		return snapshot(input.data.id, (await optionalIdentity())?.id ?? null);
	});
}
// Anchor each child write to the parent in the same transaction. No business timestamp,
// slug, text or ACL is modified. Concurrent archive/delete/edit conflicts fail closed.
export function changeInteraction(input: Validated<PairInput>) {
	return retryBoundary(async (): Promise<InteractionChange> => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, kind, active } = input.data,
			post = await visible(id),
			c = connection(),
			tableId = kind === "like" ? "likes" : "favorites";
		const before = await edge(c.reader(), tableId, id, viewer.id),
			entityId = before?.$id ?? ID.unique(),
			occurredAt = new Date().toISOString();
		let emitted: InteractionEvent | null = null;
		if (active !== !!before) {
			try {
				await atomic(post, viewer.id, async (db, transactionId) => {
					if (active)
						await db.createRow({
							databaseId: c.databaseId,
							tableId,
							rowId: entityId,
							transactionId,
							data: {
								postId: id,
								userId: viewer.id,
								createdAt: occurredAt,
								updatedAt: occurredAt,
							},
							permissions:
								kind === "favorite"
									? [Permission.read(Role.user(viewer.id))]
									: [],
						});
					if (active && kind === "like")
						await stageNotification(transactionId, {
							version: 1,
							eventId: `LIKE_CREATED:${entityId}`,
							type: "LIKE",
							actorId: viewer.id,
							recipientId: String(post.userId),
							targetId: id,
							entityId,
							occurredAt,
						});
					if (!active)
						await db.deleteRow({
							databaseId: c.databaseId,
							tableId,
							rowId: entityId,
							transactionId,
						});
				});
				emitted = event(
					kind === "like"
						? active
							? "LIKE_CREATED"
							: "LIKE_REMOVED"
						: active
							? "FAVORITE_CREATED"
							: "FAVORITE_REMOVED",
					viewer.id,
					post,
					entityId,
					occurredAt,
				);
			} catch (e) {
				// Unique pairs preserve arbitrary imported edge IDs. Only verified desired
				// state is a replay; transaction conflicts are never blindly swallowed.
				if (!isAppwrite(e, 404, 409)) throw e;
				await visible(id);
				if (!!(await edge(c.reader(), tableId, id, viewer.id)) !== active)
					throw e;
			}
		}
		return { state: await snapshot(id, viewer.id), event: emitted };
	});
}
// Likes rows carry no read permission, so they are listed with the feed reader
// key, always scoped to the signed-in viewer.
export function readSaved(input: Validated<SavedInput>) {
	return boundary(async (): Promise<SavedPage> => {
		const { viewer, sessionClient } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { kind } = input.data,
			c = connection(),
			queries = [
				Query.equal("userId", viewer.id),
				Query.orderDesc("createdAt"),
				Query.orderDesc("$id"),
				Query.limit(21),
				Query.select(["$id", "userId", "postId", "createdAt"]),
			];
		const scope = `${kind}:${viewer.id}`;
		let pivot: ReturnType<typeof parseInteractionCursor>;
		try {
			pivot = parseInteractionCursor(scope, input.data.cursor);
		} catch {
			throw new AuthFailure("invalid");
		}
		if (pivot)
			queries.push(
				Query.or([
					Query.lessThan("createdAt", pivot.time),
					Query.and([
						Query.equal("createdAt", pivot.time),
						Query.lessThan("$id", pivot.id),
					]),
				]),
			);
		const db = kind === "likes" ? c.reader() : new TablesDB(sessionClient);
		const r = await db.listRows({
			databaseId: c.databaseId,
			tableId: kind,
			queries,
			total: false,
		});
		const posts = await Promise.all(
			r.rows.slice(0, 20).map(async (row) => {
				if (row.userId !== viewer.id) throw new AuthFailure("forbidden");
				try {
					await visible(String(row.postId));
				} catch (e) {
					if (e instanceof AuthFailure && e.reason === "forbidden") return null;
					throw e;
				}
				const p = await readPost(String(row.postId));
				if (!p.ok) throw new AuthFailure("unavailable");
				return p.value;
			}),
		);
		return {
			viewerId: viewer.id,
			posts: posts.filter((p) => p !== null),
			nextCursor:
				r.rows.length > 20 && r.rows[19]
					? interactionCursor(
							scope,
							String(r.rows[19].createdAt),
							r.rows[19].$id,
						)
					: null,
		};
	});
}
