import { z } from "zod";
import { PlaceSchema } from "./geo-contract";
import { LEVELS, POSITIONS, USER_TYPES } from "./profile-contract";

const text = (max: number) => z.string().trim().max(max);
const birthday = z.iso
	.date()
	.refine(
		(v) => v >= "1900-01-01" && v <= new Date().toISOString().slice(0, 10),
	);
const position = z
	.enum([...POSITIONS, "DEFENDER", "MIDFIELDER", "FORWARD"])
	.transform(
		(v) =>
			({
				DEFENDER: "CENTRE_BACK",
				MIDFIELDER: "CENTRE_MIDFIELDER",
				FORWARD: "CENTRE_FORWARD",
			})[v as "DEFENDER"] ?? v,
	);
const positions = z
	.array(position)
	.max(11)
	.refine((v) => new Set(v).size === v.length);
const feet = z
	.array(z.enum(["LEFT", "RIGHT"]))
	.max(2)
	.refine((v) => new Set(v).size === v.length);
const common = {
	name: text(128).min(2),
	city: text(255).min(2),
	biography: text(65535),
	place: PlaceSchema.nullable().default(null),
};
export const OnboardingSchema = z.discriminatedUnion("userType", [
	z.strictObject({ ...common, userType: z.literal("USER") }),
	z.strictObject({
		...common,
		userType: z.literal("PLAYER"),
		birthDate: birthday,
		position: positions.min(1),
		foot: z.enum(["LEFT", "RIGHT", "BOTH"]),
		license: text(255),
	}),
	z.strictObject({
		...common,
		userType: z.literal("COACH"),
		birthDate: birthday,
		clubName: text(255).min(2),
	}),
	z.strictObject({
		...common,
		userType: z.literal("RECRUITER"),
		birthDate: birthday,
		clubName: text(255).min(2),
	}),
	z.strictObject({
		...common,
		userType: z.literal("CLUB"),
		clubName: text(255).min(2),
		clubSize: z.number().int().min(1).max(2147483647),
		clubPosition: text(255).min(2),
	}),
]);
export const EditProfileSchema = z
	.strictObject({
		name: common.name,
		biography: text(65535).nullable(),
		localisation: text(255).nullable(),
		fullName: text(255).nullable(),
		birthday: birthday.nullable(),
		position: positions,
		foot: feet,
		license: text(255).nullable(),
		clubSize: z.number().int().min(1).max(2147483647).nullable(),
		clubPosition: text(255).nullable(),
		jerseyNumber: z.number().int().min(0).max(99).nullable().optional(),
		club: text(128).nullable().optional(),
		level: z.enum(LEVELS).nullable().optional(),
		isOpen: z.boolean().optional(),
		// undefined keeps the stored geolocation, null clears it.
		place: PlaceSchema.nullable().optional(),
	})
	.refine((v) => !v.place || v.localisation === v.place.label);
export const ProfileIdSchema = z.strictObject({
	id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/),
});
export const UserTypeChangeSchema = z.strictObject({
	id: ProfileIdSchema.shape.id,
	userType: z.enum(USER_TYPES),
});
export const VerificationDecisionSchema = z.strictObject({
	id: ProfileIdSchema.shape.id,
	decision: z.enum(["APPROVED", "REJECTED"]),
});
export type Validated<T> = { valid: true; data: T } | { valid: false };
export function validate<T>(
	schema: z.ZodType<T>,
	value: unknown,
): Validated<T> {
	const parsed = schema.safeParse(value);
	return parsed.success ? { valid: true, data: parsed.data } : { valid: false };
}
export const validateOnboarding = (value: unknown) =>
	validate(OnboardingSchema, value);
export const validateEdit = (value: unknown) =>
	validate(EditProfileSchema, value);
export const validateProfileId = (value: unknown) =>
	validate(ProfileIdSchema, value);
export const validateUserTypeChange = (value: unknown) =>
	validate(UserTypeChangeSchema, value);
export const validateEmpty = (value: unknown) =>
	validate(z.strictObject({}), value);
export type Onboarding = z.infer<typeof OnboardingSchema>;
export type ProfileEdit = z.infer<typeof EditProfileSchema>;
export type UserTypeChange = z.infer<typeof UserTypeChangeSchema>;
export type VerificationDecision = z.infer<typeof VerificationDecisionSchema>;
export const validateVerificationDecision = (value: unknown) =>
	validate(VerificationDecisionSchema, value);
