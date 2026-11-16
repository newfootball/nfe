import { describe, expect, test } from "bun:test";
import { EditProfileSchema } from "../src/lib/profile-input";
import {
	birthYearOf,
	birthYearRange,
	publicFieldsOf,
} from "../src/lib/profile-visibility";

describe("public profile field visibility", () => {
	test("legacy rows show club and number, never the age", () => {
		expect(publicFieldsOf(null)).toEqual(["CLUB", "NUMBER"]);
		expect(publicFieldsOf(undefined)).toEqual(["CLUB", "NUMBER"]);
		expect(publicFieldsOf([])).toEqual([]);
		expect(publicFieldsOf(["NUMBER", "AGE", "x"])).toEqual(["AGE", "NUMBER"]);
	});
	test("only the birth year leaves the stored birthday", () => {
		expect(birthYearOf("2004-05-17T00:00:00.000Z")).toBe(2004);
		expect(birthYearOf("2004-05-17")).toBe(2004);
		for (const bad of [null, "", "abcd-01-01", "1850-01-01", 2004])
			expect(birthYearOf(bad)).toBe(null);
	});
	test("age range maps to an inclusive birth-year window", () => {
		const now = new Date("2026-06-01T00:00:00.000Z");
		expect(birthYearRange(18, 21, now)).toEqual({ from: 2004, to: 2008 });
		expect(birthYearRange(undefined, undefined, now)).toEqual({
			from: undefined,
			to: undefined,
		});
	});
	test("edit input accepts unique known fields only", () => {
		const base = {
			name: "Player",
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
		expect(
			EditProfileSchema.safeParse({ ...base, publicFields: ["AGE"] }).success,
		).toBe(true);
		for (const publicFields of [["AGE", "AGE"], ["EMAIL"]])
			expect(
				EditProfileSchema.safeParse({ ...base, publicFields }).success,
			).toBe(false);
	});
});
