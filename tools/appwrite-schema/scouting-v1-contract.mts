import type { Column, Index } from "./schema.mts";

export const scoutingV1Version = "scouting-v1";
export const SCOUT_VERIFICATION = ["PENDING", "VERIFIED", "REJECTED"] as const;
export const VERIFICATION_ACTIONS = [
	"REQUESTED",
	"APPROVED",
	"REJECTED",
] as const;
export type ScoutingColumn = Column | { type: "point"; required: false };
type Extension = {
	columns: Record<string, ScoutingColumn>;
	indexes: Index[];
};
const date = (required = true): Column => ({ type: "datetime", required });
const id = (): Column => ({ type: "string", size: 36, required: true });
// Optional columns on existing tables; existing rows keep null values.
export const scoutingV1Columns: Record<string, Extension> = {
	profiles: { columns: { verifiedAt: date(false) }, indexes: [] },
	private_profiles: {
		columns: {
			scoutVerification: {
				type: "enum",
				elements: [...SCOUT_VERIFICATION],
				required: false,
			},
		},
		indexes: [
			{
				key: "scout_verification",
				columns: ["scoutVerification"],
				type: "key",
			},
		],
	},
};
// Rows are owner + admin readable only; no table or row grants Role.any.
export const scoutingV1Tables: Record<string, Extension> = {
	profile_locations: {
		columns: {
			cityLocation: { type: "point", required: false },
			userType: {
				type: "enum",
				elements: ["USER", "PLAYER", "COACH", "RECRUITER", "CLUB"],
				required: true,
			},
			position: {
				type: "enum",
				elements: [
					"GOALKEEPER",
					"CENTRE_BACK",
					"RIGHT_BACK",
					"LEFT_BACK",
					"DEFENSIVE_MIDFIELDER",
					"CENTRE_MIDFIELDER",
					"ATTACKING_MIDFIELDER",
					"RIGHT_WINGER",
					"LEFT_WINGER",
					"CENTRE_FORWARD",
					"STRIKER",
				],
				required: true,
				array: true,
			},
			level: { type: "string", size: 16, required: false },
			isOpen: { type: "boolean", required: false },
			createdAt: date(),
		},
		indexes: [
			{ key: "type_created", columns: ["userType", "createdAt"], type: "key" },
		],
	},
	verification_events: {
		columns: {
			userId: id(),
			actorId: id(),
			action: {
				type: "enum",
				elements: [...VERIFICATION_ACTIONS],
				required: true,
			},
			createdAt: date(),
		},
		indexes: [
			{ key: "user_created", columns: ["userId", "createdAt"], type: "key" },
		],
	},
};
export const scoutingV1Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ scoutingV1Columns, scoutingV1Tables }))
	.digest("hex");
