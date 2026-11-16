import "@tanstack/react-start/server-only";
import { createHash } from "node:crypto";
import { type Models, Permission, Query, Role, TablesDB } from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import {
	AuthFailure,
	boundary,
	client,
	configuration,
	identity,
	isAppwrite,
	mutation,
} from "./auth-context.server";
import {
	isModerationType,
	MUTABLE_NOTIFICATION_TYPES,
	type MutableNotificationType,
	type NotificationPreferences,
	type NotificationType,
	type PushPayload,
} from "./notification-contract";
import { notificationText } from "./notification-messages";
import {
	notificationConnection,
	notificationTransaction,
} from "./notification-staging.server";
import type { Validated } from "./profile-input";
import type {
	PushForgetInput,
	PushSubscribeInput,
	PushUnsubscribeInput,
} from "./push-input";
import {
	type PushOutcome,
	sendWebPush,
	type VapidConfig,
	vapidConfig,
} from "./web-push.server";

export const PUSH_PREFERENCES_TABLE = "notification_push_preferences_v1";
export const PUSH_SUBSCRIPTIONS_TABLE = "push_subscriptions_v1";
export const PUSH_SUBSCRIPTIONS_PER_ACCOUNT = 10;

let schemaV3 = false;
// Push tables exist only once notification-v3 is applied; before, push stays off.
export async function notificationSchemaV3() {
	if (schemaV3) return true;
	const c = notificationConnection();
	try {
		await c.db.getRow({
			databaseId: c.databaseId,
			tableId: "schema_versions",
			rowId: "notification-v3",
		});
		schemaV3 = true;
	} catch (e) {
		if (!isAppwrite(e, 404)) throw e;
	}
	return schemaV3;
}
export function pushSubscriptionId(endpoint: string) {
	return createHash("sha256")
		.update(`push-v1:${endpoint}`)
		.digest("hex")
		.slice(0, 36);
}
export async function pushMutedTypes(userId: string) {
	const c = notificationConnection();
	try {
		const row = await c.db.getRow({
			databaseId: c.databaseId,
			tableId: PUSH_PREFERENCES_TABLE,
			rowId: userId,
		});
		if (row.userId !== userId) return [];
		const muted = Array.isArray(row.muted) ? row.muted : [];
		return MUTABLE_NOTIFICATION_TYPES.filter((t) => muted.includes(t));
	} catch (e) {
		if (isAppwrite(e, 404)) return [];
		throw e;
	}
}
export async function pushSettings(
	userId: string,
): Promise<NotificationPreferences["push"]> {
	const config = vapidConfig();
	if (!config || !(await notificationSchemaV3()))
		return { available: false, publicKey: null, muted: [] };
	return {
		available: true,
		publicKey: config.publicKey,
		muted: await pushMutedTypes(userId),
	};
}
// Runs inside the caller's preferences transaction (account already fenced).
export async function writePushMuted(
	transactionId: string,
	userId: string,
	muted: MutableNotificationType[],
) {
	const c = notificationConnection();
	await c.db.upsertRow({
		databaseId: c.databaseId,
		tableId: PUSH_PREFERENCES_TABLE,
		rowId: userId,
		transactionId,
		data: { userId, muted, updatedAt: new Date().toISOString() },
		permissions: [Permission.read(Role.user(userId))],
	});
}

async function viewerFor(input: Validated<{ viewerId: string }>) {
	mutation();
	const { viewer } = await identity();
	if (!input.valid) throw new AuthFailure("invalid");
	if (input.data.viewerId !== viewer.id) throw new AuthFailure("forbidden");
	if (!vapidConfig() || !(await notificationSchemaV3()))
		throw new AuthFailure("unavailable");
	return viewer;
}
async function subscriptionsOf(userId: string) {
	const c = notificationConnection();
	return (
		await c.db.listRows({
			databaseId: c.databaseId,
			tableId: PUSH_SUBSCRIPTIONS_TABLE,
			queries: [
				Query.equal("userId", userId),
				Query.orderDesc("createdAt"),
				Query.limit(PUSH_SUBSCRIPTIONS_PER_ACCOUNT + 5),
			],
			total: false,
		})
	).rows.filter((row) => row.userId === userId);
}
async function removeSubscription(rowId: string) {
	const c = notificationConnection();
	try {
		await c.db.deleteRow({
			databaseId: c.databaseId,
			tableId: PUSH_SUBSCRIPTIONS_TABLE,
			rowId,
		});
	} catch (e) {
		if (!isAppwrite(e, 404)) throw e;
	}
}
// Subscription rows carry no client ACL: only the Start server reads keys.
export function savePushSubscription(input: Validated<PushSubscribeInput>) {
	return boundary(async () => {
		const viewer = await viewerFor(input);
		if (!input.valid) throw new AuthFailure("invalid");
		const { endpoint, keys, locale } = input.data,
			c = notificationConnection();
		await notificationTransaction(c.db, async (transactionId) => {
			await fenceAccounts(transactionId, [viewer.id]);
			await c.db.upsertRow({
				databaseId: c.databaseId,
				tableId: PUSH_SUBSCRIPTIONS_TABLE,
				rowId: pushSubscriptionId(endpoint),
				transactionId,
				data: {
					userId: viewer.id,
					endpoint,
					p256dh: keys.p256dh,
					auth: keys.auth,
					locale,
					createdAt: new Date().toISOString(),
				},
				permissions: [],
			});
		});
		const stale = (await subscriptionsOf(viewer.id)).slice(
			PUSH_SUBSCRIPTIONS_PER_ACCOUNT,
		);
		for (const row of stale) await removeSubscription(row.$id);
		return { viewerId: viewer.id, subscribed: true };
	});
}
// Removes the endpoint only when it belongs to the caller.
export async function removeOwnedSubscription(
	viewerId: string,
	endpoint: string,
) {
	if (!(await notificationSchemaV3())) return { viewerId, subscribed: false };
	const c = notificationConnection(),
		rowId = pushSubscriptionId(endpoint);
	try {
		const row = await c.db.getRow({
			databaseId: c.databaseId,
			tableId: PUSH_SUBSCRIPTIONS_TABLE,
			rowId,
		});
		if (row.userId === viewerId) await removeSubscription(rowId);
	} catch (e) {
		if (!isAppwrite(e, 404)) throw e;
	}
	return { viewerId, subscribed: false };
}
export function deletePushSubscription(input: Validated<PushUnsubscribeInput>) {
	return boundary(async () => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		if (input.data.viewerId !== viewer.id) throw new AuthFailure("forbidden");
		return removeOwnedSubscription(viewer.id, input.data.endpoint);
	});
}
// Sign-out: the session owner releases this device without knowing its id.
export function forgetPushDevice(input: Validated<PushForgetInput>) {
	return boundary(async () => {
		mutation();
		const { viewer } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		return removeOwnedSubscription(viewer.id, input.data.endpoint);
	});
}

async function actorName(actorId: unknown) {
	if (typeof actorId !== "string" || !actorId) return null;
	try {
		const profile = await new TablesDB(client(configuration())).getRow({
			databaseId: notificationConnection().databaseId,
			tableId: "profiles",
			rowId: actorId,
		});
		return profile.isOnboarded && typeof profile.name === "string"
			? profile.name
			: null;
	} catch (e) {
		if (isAppwrite(e, 401, 403, 404)) return null;
		throw e;
	}
}
export function pushPayload(
	locale: "fr" | "en",
	row: { $id: string; type: NotificationType },
	name: string | null,
): PushPayload {
	return {
		title: "NFE",
		body: notificationText(locale, {
			type: row.type,
			actor: { id: null, name, image: null },
		}),
		url: `/${locale}/notifications`,
		tag: row.$id,
	};
}
type PushDeps = {
	config?: VapidConfig | null;
	send?: (
		target: { endpoint: string; p256dh: string; auth: string },
		payload: PushPayload,
		config: VapidConfig,
	) => Promise<PushOutcome>;
};
// Best effort, after the in-app notification is acknowledged: a failed push
// never retries the outbox event. Expired subscriptions are deleted.
export async function pushDelivered(
	row: Models.DefaultRow,
	{ config = vapidConfig(), send = sendWebPush }: PushDeps = {},
) {
	const result = { sent: 0, expired: 0, failed: 0 };
	if (!config || !(await notificationSchemaV3())) return result;
	const recipientId = String(row.recipientId),
		type = row.type as NotificationType;
	if (
		!isModerationType(type) &&
		(await pushMutedTypes(recipientId)).includes(type)
	)
		return result;
	const subscriptions = (await subscriptionsOf(recipientId)).slice(
		0,
		PUSH_SUBSCRIPTIONS_PER_ACCOUNT,
	);
	if (!subscriptions.length) return result;
	const name = await actorName(row.actorId);
	for (const sub of subscriptions) {
		const locale = sub.locale === "en" ? "en" : "fr";
		const outcome = await send(
			{
				endpoint: String(sub.endpoint),
				p256dh: String(sub.p256dh),
				auth: String(sub.auth),
			},
			pushPayload(locale, { $id: row.$id, type }, name),
			config,
		);
		result[outcome]++;
		if (outcome === "expired") await removeSubscription(sub.$id);
	}
	return result;
}
