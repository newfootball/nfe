import type { Column, Table } from "./schema.mts";

export const scoutingV2Version = "scouting-v2";
export const PUBLIC_PROFILE_FIELDS = ["AGE", "CLUB", "NUMBER"] as const;
const integer = (): Column => ({ type: "integer", required: false });
const text = (size: number, required = true): Column => ({
	type: "string",
	size,
	required,
});
const date = (): Column => ({ type: "datetime", required: true });
// Optional columns on existing tables; existing rows keep null values.
// profiles.birthYear is published only when the owner shows their age; the
// private copies of number and club survive while those fields are hidden.
export const scoutingV2Columns: Record<string, Table> = {
	profiles: { columns: { birthYear: integer() }, indexes: [] },
	private_profiles: {
		columns: {
			publicFields: {
				type: "enum",
				elements: [...PUBLIC_PROFILE_FIELDS],
				required: false,
				array: true,
			},
			jerseyNumber: integer(),
			clubName: text(128, false),
		},
		indexes: [],
	},
	profile_locations: {
		columns: {
			foot: {
				type: "enum",
				elements: ["LEFT", "RIGHT"],
				required: false,
				array: true,
			},
			birthYear: integer(),
		},
		indexes: [],
	},
};
// Rows are readable by their scout only; no table or row grants Role.any.
export const scoutingV2Tables: Record<string, Table> = {
	scout_shortlists: {
		columns: { scoutId: text(36), playerId: text(36), createdAt: date() },
		indexes: [
			{
				key: "scout_player",
				columns: ["scoutId", "playerId"],
				type: "unique",
			},
			{ key: "scout_created", columns: ["scoutId", "createdAt"], type: "key" },
			{ key: "player", columns: ["playerId"], type: "key" },
		],
	},
	scout_searches: {
		columns: {
			scoutId: text(36),
			name: text(64),
			query: text(1000),
			createdAt: date(),
		},
		indexes: [
			{ key: "scout_created", columns: ["scoutId", "createdAt"], type: "key" },
		],
	},
};
export const scoutingV2Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ scoutingV2Columns, scoutingV2Tables }))
	.digest("hex");
