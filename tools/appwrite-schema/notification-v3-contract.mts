import { notificationV1Types } from "./notification-v2-contract.mts";
import type { Table } from "./schema.mts";

// Additive v3: Web Push. Applied v1/v2 manifests and digests stay unchanged.
// Push preferences: row id = user id. Subscriptions: row id derives from the
// endpoint, so one browser endpoint belongs to the last account subscribing it.
export const notificationV3Tables: Record<string, Table> = {
	notification_push_preferences_v1: {
		columns: {
			userId: { type: "string", size: 36, required: true },
			muted: {
				type: "enum",
				elements: notificationV1Types,
				required: false,
				array: true,
			},
			updatedAt: { type: "datetime", required: true },
		},
		indexes: [{ key: "user_unique", columns: ["userId"], type: "unique" }],
	},
	push_subscriptions_v1: {
		columns: {
			userId: { type: "string", size: 36, required: true },
			endpoint: { type: "string", size: 1024, required: true },
			p256dh: { type: "string", size: 128, required: true },
			auth: { type: "string", size: 64, required: true },
			locale: { type: "enum", elements: ["fr", "en"], required: true },
			createdAt: { type: "datetime", required: true },
		},
		indexes: [
			{ key: "user_created", columns: ["userId", "createdAt"], type: "key" },
		],
	},
};
export const notificationV3Version = "notification-v3";
export const notificationV3Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: notificationV3Tables }))
	.digest("hex");
