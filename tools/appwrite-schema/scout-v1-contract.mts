import type { Index } from "./schema.mts";

export const scoutV1Version = "scout-v1";
export type ScoutColumn =
	| { type: "string"; size: number; required: false }
	| { type: "boolean"; required: false };
// Optional columns on profiles; existing rows keep null values.
export const scoutV1Columns: Record<
	string,
	{ columns: Record<string, ScoutColumn>; indexes: Index[] }
> = {
	profiles: {
		columns: {
			level: { type: "string", size: 16, required: false },
			isOpen: { type: "boolean", required: false },
		},
		indexes: [{ key: "scout_level", columns: ["level"], type: "key" }],
	},
};
export const scoutV1Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify(scoutV1Columns))
	.digest("hex");
