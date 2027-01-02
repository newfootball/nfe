import { z } from "zod/mini";
import { validate } from "./input";

export { type Validated, validate } from "./input";

import { PlaceSchema } from "./geo-contract";
import {
	CONTRACTS,
	GENDERS,
	HEIGHT_CM,
	LEVELS,
	POSITIONS,
	USER_TYPES,
	WEIGHT_KG,
} from "./profile-contract";
import { latestBirthDate, PUBLIC_FIELDS } from "./profile-visibility";

const text = (max: number, min?: number) =>
	z
		.string()
		.check(
			z.trim(),
			...(min === undefined ? [] : [z.minLength(min)]),
			z.maxLength(max),
		);
const uniqueItems = (v: readonly unknown[]) => new Set(v).size === v.length;
const birthday = z.iso
	.date()
	.check(
		z.refine(
			(v) => v >= "1900-01-01" && v <= new Date().toISOString().slice(0, 10),
		),
	);
const signUpBirthday = birthday.check(z.refine((v) => v <= latestBirthDate()));
const position = z.pipe(
	z.enum([...POSITIONS, "DEFENDER", "MIDFIELDER", "FORWARD"]),
	z.transform(
		(v) =>
			({
				DEFENDER: "CENTRE_BACK",
				MIDFIELDER: "CENTRE_MIDFIELDER",
				FORWARD: "CENTRE_FORWARD",
			})[v as "DEFENDER"] ?? v,
	),
);
const positions = (min?: number) =>
	z
		.array(position)
		.check(
			...(min === undefined ? [] : [z.minLength(min)]),
			z.maxLength(11),
			z.refine(uniqueItems),
		);
const feet = z
	.array(z.enum(["LEFT", "RIGHT"]))
	.check(z.maxLength(2), z.refine(uniqueItems));
const clubSize = z.int().check(z.gte(1), z.lte(2147483647));
const between = (range: { min: number; max: number }) =>
	z.int().check(z.gte(range.min), z.lte(range.max));
const common = {
	name: text(128, 2),
	city: text(255, 2),
	biography: text(65535),
	place: z._default(z.nullable(PlaceSchema), null),
};
export const OnboardingSchema = z.discriminatedUnion("userType", [
	z.strictObject({ ...common, userType: z.literal("USER") }),
	z.strictObject({
		...common,
		userType: z.literal("PLAYER"),
		birthDate: signUpBirthday,
		gender: z.enum(GENDERS),
		position: positions(1),
		foot: z.enum(["LEFT", "RIGHT", "BOTH"]),
		license: text(255),
	}),
	z.strictObject({
		...common,
		userType: z.literal("COACH"),
		birthDate: signUpBirthday,
		clubName: text(255, 2),
	}),
	z.strictObject({
		...common,
		userType: z.literal("RECRUITER"),
		birthDate: signUpBirthday,
		clubName: text(255, 2),
	}),
	z.strictObject({
		...common,
		userType: z.literal("CLUB"),
		clubName: text(255, 2),
		clubSize,
		clubPosition: text(255, 2),
	}),
]);
export const EditProfileSchema = z
	.strictObject({
		name: common.name,
		biography: z.nullable(text(65535)),
		localisation: z.nullable(text(255)),
		fullName: z.nullable(text(255)),
		birthday: z.nullable(birthday),
		position: positions(),
		foot: feet,
		license: z.nullable(text(255)),
		clubSize: z.nullable(clubSize),
		clubPosition: z.nullable(text(255)),
		jerseyNumber: z.optional(z.nullable(z.int().check(z.gte(0), z.lte(99)))),
		club: z.optional(z.nullable(text(128))),
		level: z.optional(z.nullable(z.enum(LEVELS))),
		// undefined keeps the stored private value, null clears it.
		size: z.optional(z.nullable(between(HEIGHT_CM))),
		weight: z.optional(z.nullable(between(WEIGHT_KG))),
		gender: z.optional(z.nullable(z.enum(GENDERS))),
		contract: z.optional(z.nullable(z.enum(CONTRACTS))),
		// Opt-in: verified recruiters may filter on the private player details.
		scoutVisible: z.optional(z.boolean()),
		isOpen: z.optional(z.boolean()),
		publicFields: z.optional(
			z
				.array(z.enum(PUBLIC_FIELDS))
				.check(z.maxLength(PUBLIC_FIELDS.length), z.refine(uniqueItems)),
		),
		// undefined keeps the stored geolocation, null clears it.
		place: z.optional(z.nullable(PlaceSchema)),
	})
	.check(z.refine((v) => !v.place || v.localisation === v.place.label));
const AvailabilitySchema = z.strictObject({ isOpen: z.boolean() });
export const ProfileIdSchema = z.strictObject({
	id: z.string().check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/)),
});
const UserTypeChangeSchema = z.strictObject({
	id: ProfileIdSchema.shape.id,
	userType: z.enum(USER_TYPES),
});
const VerificationDecisionSchema = z.strictObject({
	id: ProfileIdSchema.shape.id,
	decision: z.enum(["APPROVED", "REJECTED"]),
});
export const validateOnboarding = (value: unknown) =>
	validate(OnboardingSchema, value);
export const validateEdit = (value: unknown) =>
	validate(EditProfileSchema, value);
export const validateAvailability = (value: unknown) =>
	validate(AvailabilitySchema, value);
export const validateProfileId = (value: unknown) =>
	validate(ProfileIdSchema, value);
export const validateUserTypeChange = (value: unknown) =>
	validate(UserTypeChangeSchema, value);
export const validateEmpty = (value: unknown) =>
	validate(z.strictObject({}), value);
export type Onboarding = z.infer<typeof OnboardingSchema>;
export type ProfileEdit = z.infer<typeof EditProfileSchema>;
export type Availability = z.infer<typeof AvailabilitySchema>;
export type UserTypeChange = z.infer<typeof UserTypeChangeSchema>;
export type VerificationDecision = z.infer<typeof VerificationDecisionSchema>;
export const validateVerificationDecision = (value: unknown) =>
	validate(VerificationDecisionSchema, value);
