import { describe, expect, test } from "bun:test";
import { feedMessages } from "../src/lib/feed-messages";
import { homeMessages } from "../src/lib/home-messages";
import { mainNavItems } from "../src/lib/main-nav";
import { pageTitleMessages } from "../src/lib/page-title-messages";

describe("main navigation", () => {
	test("scouting accounts see Scouting instead of Explorer", () => {
		expect(mainNavItems(true)).toEqual(["scouting", "messages"]);
	});

	test("other accounts see Explorer and never Scouting", () => {
		expect(mainNavItems(false)).toEqual(["explore", "messages"]);
	});

	test("labels match the page titles they open", () => {
		for (const locale of ["fr", "en"] as const) {
			const nav = homeMessages[locale];
			expect(nav.explore).toBe(feedMessages[locale].explore);
			expect(nav.scouting).toBe(pageTitleMessages[locale].scouting);
			expect(nav.messages).toBe(pageTitleMessages[locale].messages);
		}
		expect(homeMessages.fr.explore).toBe("Explorer");
		expect(homeMessages.fr.scouting).toBe("Scouting");
	});
});
