import { canonicalImage } from "./media-contract";
// Kept aligned with tools/appwrite-schema/mapping.mts; checked by contract tests.
export const USER_TYPES = [
	"USER",
	"PLAYER",
	"COACH",
	"RECRUITER",
	"CLUB",
] as const;
export const POSITIONS = [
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
] as const;
export const LEVELS = [
	"PRO",
	"NATIONAL",
	"REGIONAL",
	"DISTRICT",
	"LEISURE",
] as const;
export const PROFILE_TABS = [
	"identity",
	"pitch",
	"clubSection",
	"settings",
] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
export type Level = (typeof LEVELS)[number];
export const GENDERS = ["male", "female"] as const;
export type Gender = (typeof GENDERS)[number];
export const CONTRACTS = ["AMATEUR", "PRO"] as const;
export type Contract = (typeof CONTRACTS)[number];
export const HEIGHT_CM = { min: 100, max: 230 } as const;
export const WEIGHT_KG = { min: 25, max: 150 } as const;
const LEVEL_TYPES = ["PLAYER", "COACH", "CLUB"] as const;
export function hasLevel(userType: unknown) {
	return (LEVEL_TYPES as readonly unknown[]).includes(userType);
}
function level(value: unknown): Level | null {
	return (LEVELS as readonly unknown[]).includes(value)
		? (value as Level)
		: null;
}
export function publicProfile(row: Record<string, unknown>) {
	return {
		id: String(row.$id),
		name: row.name as string | null,
		image: canonicalImage(row.image as string | null),
		biography: row.biography as string | null,
		position: row.position as string[],
		foot: row.foot as string[],
		localisation: row.localisation as string | null,
		userType: String(row.userType),
		level: level(row.level),
		isOpen: row.isOpen === true,
		isOnboarded: row.isOnboarded === true,
		createdAt: String(row.createdAt),
		updatedAt: row.updatedAt as string | null,
		// Badge only: set by an admin approval, cleared when the account leaves a scouting role.
		verified:
			typeof row.verifiedAt === "string" &&
			(row.userType === "RECRUITER" || row.userType === "CLUB"),
		// Owner-controlled: null whenever the matching field is hidden.
		birthYear: typeof row.birthYear === "number" ? row.birthYear : null,
		jerseyNumber:
			typeof row.jerseyNumber === "number" ? row.jerseyNumber : null,
		club: typeof row.clubName === "string" ? row.clubName : null,
	};
}
export type PublicProfile = ReturnType<typeof publicProfile>;
