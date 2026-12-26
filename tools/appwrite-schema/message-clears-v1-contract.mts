import type { Table } from "./schema.mts";

const text = (size: number) => ({
	type: "string" as const,
	size,
	required: true,
});
const date = () => ({ type: "datetime" as const, required: true });

// Additive. One row per participant who deleted a conversation for themselves
// (row id derived from the directed pair): that participant no longer sees
// messages up to clearedAt. Rows are readable by their owner only.
export const messageClearsVersion = "message-clears-v1";
export const messageClearsTables: Record<string, Table> = {
	message_clears: {
		columns: {
			ownerId: text(36),
			peerId: text(36),
			clearedAt: date(),
		},
		indexes: [
			{ key: "clear_pair", columns: ["ownerId", "peerId"], type: "unique" },
			{ key: "clear_peer", columns: ["peerId"], type: "key" },
		],
	},
};

export const messageClearsDigest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: messageClearsTables }))
	.digest("hex");
