import { describe, expect, test } from "bun:test";
import { needsOpenPrompt, openFromForm } from "../src/lib/open-prompt";

const player = { userType: "PLAYER", isOnboarded: true };

describe("open to opportunities prompt", () => {
	test("asks an onboarded player who never answered", () => {
		for (const answer of [null, undefined])
			expect(needsOpenPrompt(player, answer)).toBe(true);
	});
	test("stays hidden after either answer", () => {
		for (const answer of [true, false])
			expect(needsOpenPrompt(player, answer)).toBe(false);
	});
	test("never asks other account types or unfinished signups", () => {
		for (const userType of ["USER", "COACH", "RECRUITER", "CLUB"])
			expect(needsOpenPrompt({ ...player, userType }, null)).toBe(false);
		expect(needsOpenPrompt({ ...player, isOnboarded: false }, null)).toBe(
			false,
		);
		expect(needsOpenPrompt(null, null)).toBe(false);
		expect(needsOpenPrompt({}, undefined)).toBe(false);
	});
	test("saving the profile form does not answer in the player's place", () => {
		expect(openFromForm(false, null)).toBeUndefined();
		expect(openFromForm(true, null)).toBe(true);
		expect(openFromForm(false, true)).toBe(false);
		expect(openFromForm(false, false)).toBe(false);
	});
});
