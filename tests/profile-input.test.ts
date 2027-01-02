import { describe, expect, test } from "bun:test";
import { detectLocale } from "../src/lib/locale-policy";
import {
	LEVELS,
	POSITIONS,
	type PublicProfile,
	publicProfile,
} from "../src/lib/profile-contract";
import {
	EditProfileSchema,
	OnboardingSchema,
	validateAvailability,
	validateEmpty,
	validateUserTypeChange,
} from "../src/lib/profile-input";
import { publicProfile as schemaDTO } from "../tools/appwrite-schema/mapping.mts";
import { profileV2Definition } from "../tools/appwrite-schema/profile-v2-contract.mts";
import { enums, schemaDigest } from "../tools/appwrite-schema/schema.mts";

const common = { name: "Public name", city: "Paris", biography: "Hello" };
const player = {
	...common,
	userType: "PLAYER",
	birthDate: "2000-05-02",
	gender: "female",
	position: ["STRIKER"],
	foot: "BOTH",
	license: "Private license",
};
describe("strict availability contract", () => {
	test("only a boolean isOpen is accepted", () => {
		for (const isOpen of [true, false])
			expect(validateAvailability({ isOpen })).toEqual({
				valid: true,
				data: { isOpen },
			});
		for (const data of [
			null,
			{},
			{ isOpen: null },
			{ isOpen: "true" },
			{ isOpen: true, userId: "other" },
			{ isOpen: true, userType: "CLUB" },
		])
			expect(validateAvailability(data).valid).toBe(false);
	});
});
describe("strict onboarding contract", () => {
	test("all types and meaningful USER, club has no required birthday", () => {
		for (const data of [
			{ ...common, userType: "USER" },
			player,
			...["COACH", "RECRUITER"].map((userType) => ({
				...common,
				userType,
				birthDate: "2001-02-01",
				clubName: "Club",
			})),
			{
				...common,
				userType: "CLUB",
				clubName: "Club",
				clubSize: 12,
				clubPosition: "Director",
			},
		])
			expect(OnboardingSchema.safeParse(data).success).toBe(true);
	});
	test("eleven positions, legacy aliases, duplicate/unknown rejected", () => {
		expect(POSITIONS.join(",")).toBe(enums.Position.join(","));
		expect(
			OnboardingSchema.parse({
				...player,
				position: ["DEFENDER", "MIDFIELDER", "FORWARD"],
			}),
		).toMatchObject({
			position: ["CENTRE_BACK", "CENTRE_MIDFIELDER", "CENTRE_FORWARD"],
		});
		for (const position of POSITIONS)
			expect(
				OnboardingSchema.safeParse({ ...player, position: [position] }).success,
			).toBe(true);
		for (const position of [
			[],
			["STRIKER", "STRIKER"],
			["DEFENDER", "CENTRE_BACK"],
			["unknown"],
		])
			expect(OnboardingSchema.safeParse({ ...player, position }).success).toBe(
				false,
			);
	});
	test("malformed, future date, lengths and authority rejected", () => {
		for (const data of [
			null,
			[],
			{},
			{ ...player, gender: undefined },
			{ ...player, gender: "other" },
			{ ...player, birthDate: "2025-02-30" },
			{ ...player, birthDate: "2999-01-01" },
			{ ...player, birthDate: new Date().toISOString().slice(0, 10) },
			{ ...player, name: "x".repeat(129) },
			...[
				"id",
				"userId",
				"role",
				"$permissions",
				"labels",
				"isOnboarded",
				"email",
				"prefs",
			].map((key) => ({ ...player, [key]: "ADMIN" })),
			{ ...player, userType: "ADMIN" },
		])
			expect(OnboardingSchema.safeParse(data).success).toBe(false);
		expect(validateEmpty({ userId: "other" })).toEqual({ valid: false });
	});
	test("edit disallows authority, email, account type and duplicate feet", () => {
		const valid = {
			name: "Unique",
			biography: null,
			localisation: null,
			fullName: null,
			birthday: null,
			position: [],
			foot: [],
			license: null,
			clubSize: null,
			clubPosition: null,
		};
		expect(EditProfileSchema.safeParse(valid).success).toBe(true);
		for (const key of [
			"id",
			"userId",
			"role",
			"userType",
			"isOnboarded",
			"email",
			"labels",
		])
			expect(
				EditProfileSchema.safeParse({ ...valid, [key]: "forged" }).success,
			).toBe(false);
		expect(
			EditProfileSchema.safeParse({ ...valid, foot: ["LEFT", "LEFT"] }).success,
		).toBe(false);
		for (const level of [...LEVELS, null])
			expect(
				EditProfileSchema.safeParse({ ...valid, level, isOpen: true }).success,
			).toBe(true);
		for (const patch of [
			{ size: 182, weight: 75, gender: "male", contract: "PRO" },
			{ size: null, weight: null, gender: null, contract: null },
		])
			expect(EditProfileSchema.safeParse({ ...valid, ...patch }).success).toBe(
				true,
			);
		for (const patch of [
			{ level: "WORLD" },
			{ isOpen: "yes" },
			{ size: 99 },
			{ size: 180.5 },
			{ weight: 151 },
			{ gender: "other" },
			{ contract: "FREE" },
		])
			expect(EditProfileSchema.safeParse({ ...valid, ...patch }).success).toBe(
				false,
			);
	});
	test("public allowlist exactly matches v1; club v2 stays private", () => {
		const row = {
			$id: "id",
			image: null,
			name: "public",
			email: "secret",
			birthday: "secret",
			fullName: "secret",
			role: "ADMIN",
			license: "secret",
			clubSize: 20,
			clubPosition: "secret",
		};
		const { verified, birthYear, jerseyNumber, club, ...v1 } =
			publicProfile(row);
		expect(v1).toEqual(
			schemaDTO(row) as Omit<
				PublicProfile,
				"verified" | "birthYear" | "jerseyNumber" | "club"
			>,
		);
		expect([verified, birthYear, jerseyNumber, club]).toEqual([
			false,
			null,
			null,
			null,
		]);
		expect(Object.keys(publicProfile(row))).toEqual([
			"id",
			"name",
			"image",
			"biography",
			"position",
			"foot",
			"localisation",
			"userType",
			"level",
			"isOpen",
			"isOnboarded",
			"createdAt",
			"updatedAt",
			"verified",
			"birthYear",
			"jerseyNumber",
			"club",
		]);
		expect(Object.keys(profileV2Definition)).toEqual(["private_profiles"]);
		expect(schemaDigest.length).toBe(64);
	});
});
test("locale priority and weighted accepted language", () => {
	expect(detectLocale("fr", "en")).toBe("fr");
	expect(detectLocale("invalid", "de;q=1,en-GB;q=0.9,fr;q=0.7")).toBe("en");
	expect(detectLocale(null, "en;q=0,fr;q=0.1")).toBe("fr");
	expect(detectLocale(null, "en;q=NaN,es;q=1")).toBe("fr");
	expect(detectLocale(null, null)).toBe("fr");
});

describe("admin user type change", () => {
	test("accepts only a known type for a valid profile id", () => {
		expect(validateUserTypeChange({ id: "abc", userType: "CLUB" }).valid).toBe(
			true,
		);
		expect(validateUserTypeChange({ id: "abc", userType: "ADMIN" }).valid).toBe(
			false,
		);
		expect(validateUserTypeChange({ id: "../x", userType: "USER" }).valid).toBe(
			false,
		);
		expect(
			validateUserTypeChange({ id: "abc", userType: "USER", role: "admin" })
				.valid,
		).toBe(false);
	});
});
