import { z } from "zod/mini";
import { PlaceIdSchema, SCOUTING_RADII } from "./geo-contract";
import { LEVELS, POSITIONS, type USER_TYPES } from "./profile-contract";

export const SCOUTING_PAGE_SIZE = 20;
export const ScoutingRadiusSchema = z.union(
	SCOUTING_RADII.map((r) => z.literal(r)) as [
		z.ZodMiniLiteral<10>,
		z.ZodMiniLiteral<25>,
		z.ZodMiniLiteral<50>,
		z.ZodMiniLiteral<100>,
		z.ZodMiniLiteral<200>,
	],
);
export const ScoutingRequestSchema = z.strictObject({
	city: PlaceIdSchema,
	lon: z.number().check(z.gte(-180), z.lte(180)),
	lat: z.number().check(z.gte(-90), z.lte(90)),
	radius: z._default(ScoutingRadiusSchema, 50),
	position: z.optional(z.enum(POSITIONS)),
	level: z.optional(z.enum(LEVELS)),
	open: z.optional(z.literal(true)),
	page: z._default(z.int().check(z.gte(1), z.lte(50)), 1),
});
export type ScoutingRequest = z.infer<typeof ScoutingRequestSchema>;
export const SCOUTING_ROLES = [
	"RECRUITER",
	"CLUB",
] as const satisfies readonly (typeof USER_TYPES)[number][];
// Kept aligned with tools/appwrite-schema/scouting-v1-contract.mts.
export const SCOUT_VERIFICATION = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type ScoutVerification = (typeof SCOUT_VERIFICATION)[number];
export type ScoutAccess = "allowed" | "pending" | "rejected" | "forbidden";
export function isScoutingRole(userType: unknown) {
	return (SCOUTING_ROLES as readonly unknown[]).includes(userType);
}
// Only an admin-approved recruiter or club, or an admin, may search players.
export function scoutAccess(
	userType: unknown,
	verification: unknown,
	admin: boolean,
): ScoutAccess {
	if (admin) return "allowed";
	if (!isScoutingRole(userType)) return "forbidden";
	if (verification === "VERIFIED") return "allowed";
	return verification === "REJECTED" ? "rejected" : "pending";
}
export function canScout(
	userType: unknown,
	verification: unknown,
	admin: boolean,
) {
	return scoutAccess(userType, verification, admin) === "allowed";
}
