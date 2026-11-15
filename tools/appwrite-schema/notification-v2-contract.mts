import type { Table } from "./schema.mts";

// Additive v2: the applied notification-v1 manifest and digest stay unchanged.
export const notificationV1Types = ["LIKE", "COMMENT", "FOLLOW", "MESSAGE"];
export const notificationV2Types = [
	...notificationV1Types,
	"POST_REJECTED",
	"POST_RESTORED",
	"REPORT_REVIEWED",
];
export const notificationV2TypeColumns = [
	"notifications_v1",
	"notification_outbox_v1",
];
export const notificationV2Tables: Record<string, Table> = {
	notification_preferences_v1: {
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
};
export const notificationV2Version = "notification-v2";
export const notificationV2Digest = new Bun.CryptoHasher("sha256")
	.update(
		JSON.stringify({
			types: notificationV2Types,
			columns: notificationV2TypeColumns,
			tables: notificationV2Tables,
		}),
	)
	.digest("hex");
