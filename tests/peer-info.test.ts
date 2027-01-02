import { describe, expect, test } from "bun:test";
import { cityMapUrl } from "../src/lib/map-link";
import { peerSummary } from "../src/lib/profile-role";

describe("peer summary", () => {
	const peer = { userType: "PLAYER", localisation: "Lyon", birthYear: null };
	test("omits the age unless the member made it public", () => {
		expect(peerSummary(peer, "fr")).toBe("Joueur · Lyon");
		const age = new Date().getUTCFullYear() - 2005;
		expect(peerSummary({ ...peer, birthYear: 2005 }, "en")).toBe(
			`Player · Lyon · 2005 · ${age} y/o`,
		);
	});
	test("skips a missing city", () => {
		expect(peerSummary({ ...peer, localisation: null }, "en")).toBe("Player");
	});
});

describe("city map link", () => {
	test("searches by encoded name", () => {
		expect(cityMapUrl("Saint-Étienne & co, France")).toBe(
			"https://www.openstreetmap.org/search?query=Saint-%C3%89tienne%20%26%20co%2C%20France",
		);
	});
});
