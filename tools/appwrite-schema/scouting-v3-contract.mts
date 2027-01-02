import { type Column, enums, type Table } from "./schema.mts";

export const scoutingV3Version = "scouting-v3";
const integer = (): Column => ({ type: "integer", required: false });
const choice = (elements: string[]): Column => ({
	type: "enum",
	elements: [...elements],
	required: false,
});
// Optional columns on existing tables; existing rows keep null values.
// Physical details are copied to profile_locations (owner and admins only) while
// the player opts in (scoutVisibleAt); `licensed` never stores the licence number.
// profiles.clubFolded is set only while the owner shows their club.
export const scoutingV3Columns: Record<string, Table> = {
	profiles: {
		columns: { clubFolded: { type: "string", size: 128, required: false } },
		indexes: [],
	},
	private_profiles: {
		columns: { scoutVisibleAt: { type: "datetime", required: false } },
		indexes: [],
	},
	profile_locations: {
		columns: {
			size: integer(),
			weight: integer(),
			gender: choice(enums.Gender),
			contract: choice(["AMATEUR", "PRO"]),
			licensed: { type: "boolean", required: false },
		},
		indexes: [],
	},
	posts: {
		columns: { authorType: choice(enums.UserType) },
		indexes: [
			{
				key: "author_type_created",
				columns: ["authorType", "status", "createdAt"],
				type: "key",
			},
		],
	},
};
export const scoutingV3Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ scoutingV3Columns }))
	.digest("hex");
