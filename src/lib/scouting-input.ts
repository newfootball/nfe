import { z } from "zod/mini";
import { PlaceIdSchema, SCOUTING_RADII } from "./geo-contract";
import {
	CONTRACTS,
	GENDERS,
	HEIGHT_CM,
	LEVELS,
	POSITIONS,
	type USER_TYPES,
	WEIGHT_KG,
} from "./profile-contract";
import { MIN_AGE } from "./profile-visibility";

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
export const SCOUTING_MIN_AGE = MIN_AGE;
export const SCOUTING_MAX_AGE = 60;
const age = z.optional(
	z.int().check(z.gte(SCOUTING_MIN_AGE), z.lte(SCOUTING_MAX_AGE)),
);
const between = (range: { min: number; max: number }) =>
	z.optional(z.int().check(z.gte(range.min), z.lte(range.max)));
// Matched against the details of players who accepted to be searched on them.
export const physicalFilters = {
	minSize: between(HEIGHT_CM),
	maxSize: between(HEIGHT_CM),
	minWeight: between(WEIGHT_KG),
	maxWeight: between(WEIGHT_KG),
	gender: z.optional(z.enum(GENDERS)),
	contract: z.optional(z.enum(CONTRACTS)),
	licensed: z.optional(z.boolean()),
};
const PHYSICAL_KEYS = Object.keys(
	physicalFilters,
) as (keyof typeof physicalFilters)[];
export type PhysicalFilters = z.infer<z.ZodMiniObject<typeof physicalFilters>>;
export const hasPhysicalFilter = (v: PhysicalFilters) =>
	PHYSICAL_KEYS.some((key) => v[key] !== undefined);
const filters = {
	...physicalFilters,
	city: PlaceIdSchema,
	lon: z.number().check(z.gte(-180), z.lte(180)),
	lat: z.number().check(z.gte(-90), z.lte(90)),
	radius: z._default(ScoutingRadiusSchema, 50),
	position: z.optional(z.enum(POSITIONS)),
	level: z.optional(z.enum(LEVELS)),
	open: z.optional(z.literal(true)),
	foot: z.optional(z.enum(["LEFT", "RIGHT"])),
	minAge: age,
	maxAge: age,
};
const ordered = (min?: number, max?: number) =>
	min === undefined || max === undefined || min <= max;
const rangeOrder = <
	T extends PhysicalFilters & { minAge?: number; maxAge?: number },
>() =>
	z.refine<T>(
		(v) =>
			ordered(v.minAge, v.maxAge) &&
			ordered(v.minSize, v.maxSize) &&
			ordered(v.minWeight, v.maxWeight),
	);
// Without a city the search lists the most recent players open to opportunities.
export const ScoutingRequestSchema = z
	.strictObject({
		...filters,
		city: z.optional(filters.city),
		lon: z.optional(filters.lon),
		lat: z.optional(filters.lat),
		page: z._default(z.int().check(z.gte(1), z.lte(50)), 1),
	})
	.check(
		rangeOrder(),
		z.refine(
			(v) =>
				(v.city === undefined) === (v.lon === undefined) &&
				(v.city === undefined) === (v.lat === undefined),
		),
	);
export type ScoutingRequest = z.infer<typeof ScoutingRequestSchema>;
export const SHORTLIST_LIMIT = 100;
export const SAVED_SEARCH_LIMIT = 20;
const rowId = z.string().check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/));
const SavedSearchQuerySchema = z
	.strictObject({
		...filters,
		label: z.string().check(z.trim(), z.minLength(1), z.maxLength(255)),
	})
	.check(rangeOrder());
export type SavedSearchQuery = z.infer<typeof SavedSearchQuerySchema>;
// Searches saved when the minimum age was lower are raised to the current one.
export function parseSavedSearch(json: string): SavedSearchQuery | null {
	try {
		const raw = JSON.parse(json);
		for (const key of ["minAge", "maxAge"])
			if (typeof raw?.[key] === "number")
				raw[key] = Math.max(raw[key], SCOUTING_MIN_AGE);
		return SavedSearchQuerySchema.safeParse(raw).data ?? null;
	} catch {
		return null;
	}
}
export const SavedSearchSchema = z.strictObject({
	name: z.string().check(z.trim(), z.minLength(1), z.maxLength(64)),
	search: SavedSearchQuerySchema,
});
export const ShortlistChangeSchema = z.strictObject({
	playerId: rowId,
	saved: z.boolean(),
});
export const ScoutRowIdSchema = z.strictObject({ id: rowId });
export const SavedSearchAlertsSchema = z.strictObject({
	id: rowId,
	enabled: z.boolean(),
});
export type SavedSearchAlerts = z.infer<typeof SavedSearchAlertsSchema>;
export type SavedSearchInput = z.infer<typeof SavedSearchSchema>;
export type ShortlistChange = z.infer<typeof ShortlistChangeSchema>;
const SCOUTING_ROLES = [
	"RECRUITER",
	"CLUB",
] as const satisfies readonly (typeof USER_TYPES)[number][];
type ScoutAccess = "allowed" | "pending" | "rejected" | "forbidden";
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
