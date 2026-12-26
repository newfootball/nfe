import "@tanstack/react-start/server-only";
import { getCookie } from "@tanstack/react-start/server";
import { ID, Permission, Query, Role, TablesDB } from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	appwriteDatabaseId,
	boundary,
	client,
	configuration,
	identity,
	isAppwrite,
	mutation,
	roleDB,
} from "./auth-context.server";
import type {
	FollowAmong,
	FollowChange,
	FollowEvent,
	FollowPage,
	FollowState,
} from "./follow-contract";
import type {
	FollowAmongInput,
	FollowInput,
	FollowListInput,
} from "./follow-input";
import {
	notificationTransaction,
	stageNotification,
} from "./notification-staging.server";
import { publicProfile } from "./profile-contract";
import type { Validated } from "./profile-input";
import { blockedAmong, hasBlocked } from "./safety.server";

function connection() {
	const databaseId = appwriteDatabaseId();
	return { databaseId, db: new TablesDB(client(configuration())) };
}
const writer = () => roleDB("START_APPWRITE_FOLLOW_WRITER_KEY");
async function visible(id: string) {
	const { db, databaseId } = connection();
	try {
		const row = await db.getRow({ databaseId, tableId: "profiles", rowId: id });
		if (!row.isOnboarded) throw new AuthFailure("forbidden");
		return publicProfile(row);
	} catch (e) {
		if (isAppwrite(e, 401, 403, 404)) throw new AuthFailure("forbidden");
		throw e;
	}
}
async function optionalIdentity() {
	if (!getCookie(configuration().cookie.name)) return null;
	try {
		return (await identity()).viewer.id;
	} catch (e) {
		if (e instanceof AuthFailure && e.reason === "unauthorized") return null;
		throw e;
	}
}
async function pair(actorId: string, targetId: string) {
	const { db, databaseId } = connection();
	const result = await db.listRows({
		databaseId,
		tableId: "follows",
		queries: [
			Query.equal("followerId", actorId),
			Query.equal("followingId", targetId),
			Query.select(["$id", "createdAt"]),
			Query.limit(1),
		],
		total: false,
	});
	return result.rows[0] ?? null;
}
async function state(
	targetId: string,
	viewerId: string | null,
): Promise<FollowState> {
	await visible(targetId);
	// An account that blocked the viewer is invisible to them.
	if (
		viewerId &&
		viewerId !== targetId &&
		(await hasBlocked(targetId, viewerId))
	)
		throw new AuthFailure("forbidden");
	const { db, databaseId } = connection();
	const count = async (field: string) => {
		const result = await db.listRows({
			databaseId,
			tableId: "follows",
			queries: [
				Query.equal(field, targetId),
				Query.limit(1),
				Query.select(["$id"]),
			],
			total: true,
		});
		return result.total;
	};
	const [followers, followings, edge, blocked] = await Promise.all([
		count("followingId"),
		count("followerId"),
		viewerId ? pair(viewerId, targetId) : null,
		viewerId && viewerId !== targetId ? hasBlocked(viewerId, targetId) : false,
	]);
	return {
		targetId,
		viewerId,
		following: !!edge,
		followers,
		followings,
		blocked,
	};
}
export function readFollowState(input: Validated<{ id: string }>) {
	return boundary(async () => {
		if (!input.valid) throw new AuthFailure("invalid");
		return state(input.data.id, await optionalIdentity());
	});
}
export function readFollowedAmong(input: Validated<FollowAmongInput>) {
	return boundary(async (): Promise<FollowAmong> => {
		if (!input.valid) throw new AuthFailure("invalid");
		const viewerId = await optionalIdentity();
		if (!viewerId) return { viewerId, following: [] };
		const ids = [...new Set(input.data.ids)];
		const { db, databaseId } = connection();
		const { rows } = await db.listRows({
			databaseId,
			tableId: "follows",
			queries: [
				Query.equal("followerId", viewerId),
				Query.equal("followingId", ids),
				Query.select(["followingId"]),
				Query.limit(ids.length),
			],
			total: false,
		});
		return { viewerId, following: rows.map((row) => String(row.followingId)) };
	});
}
function eventKind(following: boolean, edgeId: string) {
	return following
		? { type: "FOLLOW_CREATED" as const, eventId: `follow:${edgeId}` }
		: { type: "FOLLOW_REMOVED" as const, eventId: `unfollow:${edgeId}` };
}
function concurrentReplay(error: unknown, following: boolean) {
	return isAppwrite(error, following ? 409 : 404);
}
export async function verifyFollowReplay(
	error: unknown,
	following: boolean,
	readPair: () => Promise<unknown>,
) {
	if (!concurrentReplay(error, following)) throw error;
	if (!!(await readPair()) !== following) throw error;
}
export function changeFollow(input: Validated<FollowInput>) {
	return boundary(async (): Promise<FollowChange> => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, following } = input.data;
		if (id === viewer.id) throw new AuthFailure("forbidden");
		await Promise.all([visible(id), visible(viewer.id)]);
		if (following && (await blockedAmong(viewer.id, [id])).size)
			throw new AuthFailure("forbidden");
		const { databaseId } = connection();
		const before = await pair(viewer.id, id);
		let event: FollowEvent | null = null;
		const occurredAt = new Date().toISOString();
		const edgeId = before?.$id ?? ID.unique();
		try {
			if (following && !before) {
				const db = writer();
				await notificationTransaction(db, async (transactionId) => {
					await fenceAccounts(transactionId, [viewer.id, id]);
					await db.createRow({
						databaseId,
						tableId: "follows",
						rowId: edgeId,
						transactionId,
						data: {
							followerId: viewer.id,
							followingId: id,
							createdAt: occurredAt,
							updatedAt: occurredAt,
						},
						permissions: [Permission.read(Role.any())],
					});
					await stageNotification(transactionId, {
						version: 1,
						eventId: `follow:${edgeId}`,
						type: "FOLLOW",
						actorId: viewer.id,
						recipientId: id,
						targetId: viewer.id,
						entityId: edgeId,
						occurredAt,
					});
				});
			} else if (!following && before) {
				const db = writer();
				await notificationTransaction(db, async (transactionId) => {
					await fenceAccounts(transactionId, [viewer.id, id]);
					await db.deleteRow({
						databaseId,
						tableId: "follows",
						rowId: edgeId,
						transactionId,
					});
				});
			} else return { state: await state(id, viewer.id), event: null };
			event = {
				version: 1,
				...eventKind(following, edgeId),
				actorId: viewer.id,
				recipientId: id,
				edgeId,
				occurredAt,
			};
		} catch (e) {
			// Unique pair covers imported edges with arbitrary IDs as well as concurrent
			// creates. A missing delete was already applied by a concurrent request.
			await verifyFollowReplay(e, following, () => pair(viewer.id, id));
		}
		return { state: await state(id, viewer.id), event };
	});
}
export function readOwnFollows(input: Validated<FollowListInput>) {
	return boundary(async (): Promise<FollowPage> => {
		const { viewer, sessionClient } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		const { direction, cursor } = input.data;
		const { databaseId } = connection();
		const field = direction === "following" ? "followerId" : "followingId";
		const other = direction === "following" ? "followingId" : "followerId";
		const queries = [
			Query.equal(field, viewer.id),
			Query.orderAsc("$id"),
			Query.limit(21),
			Query.select(["$id", other]),
		];
		if (cursor) queries.push(Query.greaterThan("$id", cursor));
		const result = await new TablesDB(sessionClient).listRows({
			databaseId,
			tableId: "follows",
			queries,
			total: false,
		});
		const rows = result.rows.slice(0, 20);
		const profiles = await Promise.all(
			rows.map(async (row) => {
				try {
					return await visible(String(row[other]));
				} catch (e) {
					if (e instanceof AuthFailure && e.reason === "forbidden") return null;
					throw e;
				}
			}),
		);
		return {
			viewerId: viewer.id,
			profiles: profiles.filter((p) => p !== null),
			nextCursor: result.rows.length > 20 ? (rows.at(-1)?.$id ?? null) : null,
		};
	});
}
