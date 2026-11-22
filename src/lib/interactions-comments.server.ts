import "@tanstack/react-start/server-only";
import { createHash } from "node:crypto";
import { type Models, Query, type TablesDB } from "node-appwrite";
import {
	AuthFailure,
	identity,
	isAppwrite,
	mutation,
} from "./auth-context.server";
import { safeImage } from "./feed-contract";
import { InteractionRevisionConflict } from "./interactions-concurrency";
import type {
	CommentPage,
	InteractionChange,
	InteractionEvent,
} from "./interactions-contract";
import {
	atomic,
	connection,
	event,
	optionalIdentity,
	retryBoundary,
	snapshot,
	visible,
} from "./interactions-db.server";
import type {
	CommentInput,
	DeleteInput,
	PageInput,
} from "./interactions-input";
import {
	interactionCursor,
	parseInteractionCursor,
} from "./interactions-input";
import { stageNotification } from "./notification-staging.server";
import type { Validated } from "./profile-input";
import { blockedAmong } from "./safety.server";

export function createComment(input: Validated<CommentInput>) {
	return retryBoundary(async (): Promise<InteractionChange> => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, content, requestId } = input.data,
			post = await visible(id),
			c = connection();
		if ((await blockedAmong(viewer.id, [String(post.userId)])).size)
			throw new AuthFailure("forbidden");
		// Same logical request is stable across retries; another actor cannot reserve it.
		const entityId = createHash("sha256")
			.update(JSON.stringify([viewer.id, id, requestId]))
			.digest("hex")
			.slice(0, 36);
		try {
			const previous = await c.reader().getRow({
				databaseId: c.databaseId,
				tableId: "comments",
				rowId: entityId,
				queries: [Query.select(["postId", "userId", "content"])],
			});
			if (
				previous.userId !== viewer.id ||
				previous.postId !== id ||
				previous.content !== content
			)
				throw new AuthFailure("invalid");
			return { state: await snapshot(id, viewer.id), event: null };
		} catch (error) {
			if (!isAppwrite(error, 404)) throw error;
		}
		const occurredAt = new Date().toISOString();
		let emitted: InteractionEvent | null = null;
		try {
			await atomic(post, viewer.id, async (db, transactionId) => {
				await db.createRow({
					databaseId: c.databaseId,
					tableId: "comments",
					rowId: entityId,
					transactionId,
					data: {
						postId: id,
						userId: viewer.id,
						content,
						createdAt: occurredAt,
						updatedAt: occurredAt,
					},
					permissions: [],
				});
				await stageNotification(transactionId, {
					version: 1,
					eventId: `COMMENT_CREATED:${entityId}`,
					type: "COMMENT",
					actorId: viewer.id,
					recipientId: String(post.userId),
					targetId: id,
					entityId,
					occurredAt,
				});
			});
			emitted = event("COMMENT_CREATED", viewer.id, post, entityId, occurredAt);
		} catch (e) {
			if (!isAppwrite(e, 409)) throw e;
			let existing: Models.DefaultRow;
			try {
				existing = await c.reader().getRow({
					databaseId: c.databaseId,
					tableId: "comments",
					rowId: entityId,
					queries: [Query.select(["postId", "userId", "content"])],
				});
			} catch (missing) {
				if (isAppwrite(missing, 404)) throw new InteractionRevisionConflict();
				throw missing;
			}
			if (
				existing.userId !== viewer.id ||
				existing.postId !== id ||
				existing.content !== content
			)
				throw new AuthFailure("invalid");
		}
		return { state: await snapshot(id, viewer.id), event: emitted };
	});
}
export async function deleteCommentAnchored(
	post: Models.DefaultRow,
	actorId: string,
	comment: Models.DefaultRow,
	run: (
		post: Models.DefaultRow,
		actorId: string,
		authorId: string,
		remove: (db: TablesDB, tx: string) => Promise<void>,
	) => Promise<void>,
) {
	await run(
		post,
		actorId,
		String(comment.userId),
		async (db, transactionId) => {
			await db.deleteRow({
				databaseId: connection().databaseId,
				tableId: "comments",
				rowId: comment.$id,
				transactionId,
			});
		},
	);
}
export function removeComment(input: Validated<DeleteInput>) {
	return retryBoundary(async (): Promise<InteractionChange> => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, commentId } = input.data,
			post = await visible(id),
			c = connection();
		let comment: Models.DefaultRow;
		try {
			comment = await c.reader().getRow({
				databaseId: c.databaseId,
				tableId: "comments",
				rowId: commentId,
				queries: [Query.select(["postId", "userId"])],
			});
		} catch (e) {
			if (isAppwrite(e, 404)) throw new AuthFailure("forbidden");
			throw e;
		}
		if (
			comment.postId !== id ||
			(comment.userId !== viewer.id && viewer.role !== "admin")
		)
			throw new AuthFailure("forbidden");
		let emitted: InteractionEvent | null = null;
		try {
			await deleteCommentAnchored(
				post,
				viewer.id,
				comment,
				(parent, actor, author, remove) =>
					atomic(parent, actor, remove, [author]),
			);
			emitted = event(
				"COMMENT_REMOVED",
				viewer.id,
				post,
				commentId,
				new Date().toISOString(),
			);
		} catch (e) {
			if (!isAppwrite(e, 404)) throw e;
		}
		return { state: await snapshot(id, viewer.id), event: emitted };
	});
}
export function readComments(input: Validated<PageInput>) {
	return retryBoundary(async (): Promise<CommentPage> => {
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, cursor } = input.data,
			scope = `comments:${id}`,
			before = await visible(id),
			viewer = await optionalIdentity(),
			c = connection();
		const queries = [
			Query.equal("postId", id),
			Query.orderDesc("createdAt"),
			Query.orderDesc("$id"),
			Query.limit(21),
			Query.select(["$id", "userId", "content", "createdAt"]),
		];
		let pivot: ReturnType<typeof parseInteractionCursor>;
		try {
			pivot = parseInteractionCursor(scope, cursor);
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
		const r = await c.reader().listRows({
			databaseId: c.databaseId,
			tableId: "comments",
			queries,
			total: false,
		});
		const page = r.rows.slice(0, 20),
			hidden = await blockedAmong(viewer?.id ?? null, [
				String(before.userId),
				...page.map((row) => String(row.userId)),
			]);
		// The post of an account in a block relationship is not visible at all.
		if (hidden.has(String(before.userId))) throw new AuthFailure("forbidden");
		const comments = await Promise.all(
			page
				.filter((row) => !hidden.has(String(row.userId)))
				.map(async (row) => {
					let name: string | null = null,
						image: string | null = null;
					try {
						const p = await c.publicDB.getRow({
							databaseId: c.databaseId,
							tableId: "profiles",
							rowId: String(row.userId),
							queries: [Query.select(["name", "image", "isOnboarded"])],
						});
						if (p.isOnboarded) {
							name = typeof p.name === "string" ? p.name : null;
							image = safeImage(typeof p.image === "string" ? p.image : null);
						}
					} catch (e) {
						if (!isAppwrite(e, 401, 403, 404)) throw e;
					}
					return {
						id: row.$id,
						content: String(row.content),
						createdAt: new Date(String(row.createdAt)).toISOString(),
						author: { id: String(row.userId), name, image },
						canDelete:
							!!viewer && (viewer.id === row.userId || viewer.role === "admin"),
					};
				}),
		);
		if ((await visible(id)).$updatedAt !== before.$updatedAt)
			throw new InteractionRevisionConflict();
		return {
			viewerId: viewer?.id ?? null,
			comments,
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
