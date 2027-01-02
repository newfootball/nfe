import {
	notificationV2TypeColumns,
	notificationV2Types,
} from "./notification-v2-contract.mts";

// Additive v4: saved-search alerts. Applied v1-v3 manifests and digests stay unchanged.
export const notificationV4Types = [...notificationV2Types, "PLAYER_MATCH"];
export const notificationV4TypeColumns = [...notificationV2TypeColumns];
export const notificationV4Version = "notification-v4";
export const notificationV4Digest = new Bun.CryptoHasher("sha256")
	.update(
		JSON.stringify({
			types: notificationV4Types,
			columns: notificationV4TypeColumns,
		}),
	)
	.digest("hex");
