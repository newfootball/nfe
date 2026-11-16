import { z } from "zod";
import { PlaceIdSchema, SCOUTING_RADII } from "./geo-contract";
import { LEVELS, POSITIONS, type USER_TYPES } from "./profile-contract";

export const SCOUTING_PAGE_SIZE = 20;
export const ScoutingRadiusSchema = z.union(
	SCOUTING_RADII.map((r) => z.literal(r)) as [
		z.ZodLiteral<10>,
		z.ZodLiteral<25>,
		z.ZodLiteral<50>,
		z.ZodLiteral<100>,
		z.ZodLiteral<200>,
	],
);
export const ScoutingRequestSchema = z.strictObject({
	city: PlaceIdSchema,
	lon: z.number().finite().min(-180).max(180),
	lat: z.number().finite().min(-90).max(90),
	radius: ScoutingRadiusSchema.default(50),
	position: z.enum(POSITIONS).optional(),
	level: z.enum(LEVELS).optional(),
	open: z.literal(true).optional(),
	page: z.number().int().min(1).max(50).default(1),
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
