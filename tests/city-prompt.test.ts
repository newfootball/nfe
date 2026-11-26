import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { needsCityPrompt } from "../src/lib/city-prompt";

const place = { id: "R1", label: "Lyon", lon: 4.8, lat: 45.7, country: "FR" };
const profile = { userType: "PLAYER", localisation: "Lyon" };

describe("city prompt", () => {
	test("shows while the owner's city is not geolocated", () => {
		expect(needsCityPrompt({ profile, place: null })).toBe(true);
		expect(
			needsCityPrompt({
				profile: { ...profile, localisation: null },
				place: null,
			}),
		).toBe(true);
		expect(
			needsCityPrompt({
				profile: { ...profile, userType: "COACH" },
				place: null,
			}),
		).toBe(true);
	});
	test("hides once the city is geolocated or without a profile", () => {
		expect(needsCityPrompt({ profile, place })).toBe(false);
		expect(needsCityPrompt({ profile: null, place: null })).toBe(false);
	});
	test("is rendered on the owner's hub only, never on a public profile", () => {
		const read = (path: string) =>
			readFileSync(join(import.meta.dir, "..", path), "utf8");
		expect(read("src/routes/$locale.profile.tsx")).toContain(
			"needsCityPrompt(own) && <CityPrompt",
		);
		expect(read("src/routes/$locale.user.$id.tsx")).not.toContain("CityPrompt");
		expect(read("src/components/profile/profile-view.tsx")).not.toContain(
			"CityPrompt",
		);
	});
});
