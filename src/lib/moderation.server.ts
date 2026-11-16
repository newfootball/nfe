import { fenceAccounts } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { ID, Permission, Query, Role } from "node-appwrite";
import {
	AuthFailure,
	boundary,
	identity,
	mutation,
} from "./auth-context.server";
import {
	REPORT_QUOTA,
	reportQuotaReached,
	reportQuotaSince,
	spamScore,
} from "./moderation-contract";
import {
	admin,
	adminACL,
	anchor,
	atomic,
	connection,
	get,
	visible,
} from "./moderation-db.server";
import type {
	DecisionInput,
	PostDecisionInput,
	ReportInput,
} from "./moderation-input";
import { stageModerationNotification } from "./notification-staging.server";
import type { Validated } from "./profile-input";

export function createReport(input: Validated<ReportInput>) {
	return boundary(async () => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { postId, reason, details } = input.data,
			p = await visible(postId),
			c = connection();
		const existing = await c.db.listRows({
			databaseId: c.databaseId,
			tableId: "signals",
			queries: [
				Query.equal("postId", postId),
				Query.equal("userId", viewer.id),
				Query.limit(1),
				Query.select(["$id"]),
			],
			total: false,
		});
		if (existing.rows.length) return { created: false, limited: false };
		// Per-account cap across all posts: one account cannot flood the queue
		// or push many posts past the spam thresholds on its own.
		const recent = await c.db.listRows({
			databaseId: c.databaseId,
			tableId: "signals",
			queries: [
				Query.equal("userId", viewer.id),
				Query.greaterThanEqual("createdAt", reportQuotaSince(Date.now())),
				Query.limit(REPORT_QUOTA.count),
				Query.select(["$id"]),
			],
			total: false,
		});
		if (reportQuotaReached(recent.rows.length))
			return { created: false, limited: true };
		await atomic(async (db, databaseId, tx) => {
			await fenceAccounts(tx, [viewer.id, String(p.userId)]);
			await anchor(db, databaseId, tx, p);
			const count = await c.db.listRows({
				databaseId,
				tableId: "signals",
				queries: [
					Query.equal("postId", postId),
					Query.limit(1),
					Query.select(["$id"]),
				],
				total: true,
			});
			const now = new Date().toISOString();
			await db.createRow({
				databaseId,
				tableId: "signals",
				rowId: ID.unique(),
				transactionId: tx,
				permissions: adminACL,
				data: {
					postId,
					userId: viewer.id,
					reason,
					details: details || null,
					status: "PENDING",
					createdAt: now,
					updatedAt: now,
				},
			});
			const score = spamScore(count.total + 1);
			// Legacy reporting never downgrades a preexisting score below the first threshold.
			if (score === "NONE") return;
			const previous = await c.db.listRows({
				databaseId,
				tableId: "post_private",
				queries: [Query.equal("$id", postId), Query.limit(1)],
				total: false,
			});
			if (previous.rows.length)
				await db.updateRow({
					databaseId,
					tableId: "post_private",
					rowId: postId,
					data: { spamScore: score },
					permissions: adminACL,
					transactionId: tx,
				});
			else
				await db.createRow({
					databaseId,
					tableId: "post_private",
					rowId: postId,
					data: { spamScore: score },
					permissions: adminACL,
					transactionId: tx,
				});
		});
		return { created: true, limited: false };
	});
}
export function decideReport(input: Validated<DecisionInput>) {
	return boundary(async () => {
		mutation();
		const adminViewer = await admin();
		if (!input.valid) throw new AuthFailure("invalid");
		const { signalId, postId, operation, postVersion, signalVersion } =
			input.data;
		const s = await get("signals", signalId),
			p = await get("posts", postId);
		if (
			s.postId !== p.$id ||
			s.status !== "PENDING" ||
			s.$updatedAt !== signalVersion ||
			p.$updatedAt !== postVersion
		)
			throw new AuthFailure("forbidden");
		await atomic(async (db, databaseId, transactionId) => {
			await fenceAccounts(transactionId, [
				adminViewer.id,
				String(p.userId),
				String(s.userId),
			]);
			await anchor(db, databaseId, transactionId, p);
			await db.updateRow({
				databaseId,
				tableId: "signals",
				rowId: signalId,
				transactionId,
				data: { status: operation === "dismiss" ? "DISMISSED" : "REVIEWED" },
				permissions: adminACL,
			});
			const current = await get("signals", signalId);
			if (
				current.postId !== postId ||
				current.$updatedAt !== signalVersion ||
				current.status !== "PENDING"
			)
				throw new AuthFailure("forbidden");
			if (operation === "reject")
				await db.updateRow({
					databaseId,
					tableId: "posts",
					rowId: postId,
					transactionId,
					data: { status: "REJECTED" },
					permissions: [
						...adminACL,
						Permission.read(Role.user(String(p.userId))),
					],
				});
			const occurredAt = new Date().toISOString();
			await stageModerationNotification(transactionId, adminViewer.id, {
				version: 1,
				eventId: `REPORT_REVIEWED:${signalId}`,
				type: "REPORT_REVIEWED",
				recipientId: String(s.userId),
				targetId: postId,
				entityId: signalId,
				occurredAt,
			});
			if (operation === "reject")
				await stageModerationNotification(transactionId, adminViewer.id, {
					version: 1,
					eventId: `POST_REJECTED:${postId}:${postVersion}`,
					type: "POST_REJECTED",
					recipientId: String(p.userId),
					targetId: postId,
					entityId: postId,
					occurredAt,
				});
		});
		return { postId, signalId, operation };
	});
}
export function decidePost(input: Validated<PostDecisionInput>) {
	return boundary(async () => {
		mutation();
		const adminViewer = await admin();
		if (!input.valid) throw new AuthFailure("invalid");
		const { postId, operation, postVersion } = input.data;
		const p = await get("posts", postId);
		const from = operation === "reject" ? "PUBLISHED" : "REJECTED";
		if (p.status !== from || p.$updatedAt !== postVersion)
			throw new AuthFailure("forbidden");
		if (operation === "restore") {
			const owner = await get("profiles", String(p.userId));
			if (!owner.isOnboarded) throw new AuthFailure("forbidden");
		}
		await atomic(async (db, databaseId, transactionId) => {
			await fenceAccounts(transactionId, [adminViewer.id, String(p.userId)]);
			await anchor(db, databaseId, transactionId, p);
			await db.updateRow({
				databaseId,
				tableId: "posts",
				rowId: postId,
				transactionId,
				data: { status: operation === "reject" ? "REJECTED" : "PUBLISHED" },
				permissions:
					operation === "reject"
						? [...adminACL, Permission.read(Role.user(String(p.userId)))]
						: [Permission.read(Role.any())],
			});
			const type = operation === "reject" ? "POST_REJECTED" : "POST_RESTORED";
			await stageModerationNotification(transactionId, adminViewer.id, {
				version: 1,
				eventId: `${type}:${postId}:${postVersion}`,
				type,
				recipientId: String(p.userId),
				targetId: postId,
				entityId: postId,
				occurredAt: new Date().toISOString(),
			});
		});
		return { postId, operation };
	});
}
