import { expect, test } from "bun:test";
import { profileRole } from "../src/lib/profile-role";

const base = {
	position: [] as string[],
	userType: "USER",
	club: null as string | null,
	localisation: null as string | null,
};

test("profile role prefers the first position, then the account type", () => {
	expect(
		profileRole(
			{ ...base, userType: "PLAYER", position: ["STRIKER", "GOALKEEPER"] },
			"fr",
		),
	).toBe("Buteur");
	expect(profileRole({ ...base, userType: "COACH" }, "en")).toBe("Coach");
	expect(profileRole({ ...base, userType: "UNKNOWN" }, "en")).toBe("");
});

test("profile role appends the club, else the location", () => {
	expect(
		profileRole(
			{ ...base, userType: "PLAYER", club: "FC Nord", localisation: "Lille" },
			"fr",
		),
	).toBe("Joueur · FC Nord");
	expect(profileRole({ ...base, localisation: "Lille" }, "en")).toBe(
		"Supporter · Lille",
	);
});
