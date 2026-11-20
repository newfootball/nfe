import { describe, expect, test } from "bun:test";
import { bannerReserve } from "../src/components/replay-consent-banner";

describe("replay consent banner", () => {
	test("reserves the space from its top edge to the viewport bottom", () => {
		expect(bannerReserve(844, 626)).toBe(226);
		expect(bannerReserve(844, 625.4)).toBe(227);
	});
	test("never reserves negative space", () => {
		expect(bannerReserve(600, 900)).toBe(0);
	});
});
