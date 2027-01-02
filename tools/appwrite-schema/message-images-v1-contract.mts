import type { Table } from "./schema.mts";

const text = (size: number) => ({
	type: "string" as const,
	size,
	required: true,
});

// Additive. Links a private message to its single image: the row id is the
// message id and assetId names the media_assets row. Both participants may read
// it, exactly like the message; the asset itself stays owner-only.
export const messageImagesVersion = "message-images-v1";
export const messageImagesTables: Record<string, Table> = {
	message_images: {
		columns: {
			assetId: text(36),
			fromUserId: text(36),
			toUserId: text(36),
			width: { type: "integer", required: true },
			height: { type: "integer", required: true },
			createdAt: { type: "datetime", required: true },
		},
		indexes: [
			{ key: "image_asset", columns: ["assetId"], type: "unique" },
			{ key: "image_sender", columns: ["fromUserId"], type: "key" },
			{ key: "image_recipient", columns: ["toUserId"], type: "key" },
		],
	},
};

export const messageImagesDigest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: messageImagesTables }))
	.digest("hex");
