import type { Index } from "./schema.mts";

export const mediaQuotaV1Version = "media-quota-v1";
// Keeps the rolling 24h per-owner upload quota query on an index.
export const mediaQuotaV1Indexes: Record<string, Index[]> = {
	media_assets: [
		{ key: "owner_created", columns: ["ownerId", "createdAt"], type: "key" },
	],
};
export const mediaQuotaV1Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify(mediaQuotaV1Indexes))
	.digest("hex");
