import { expect, test } from "bun:test";
import { publicPageContent } from "../src/lib/public-page-content";

for (const locale of ["fr", "en"] as const) {
	test(`${locale} About page names the product NFE`, () => {
		const text = JSON.stringify(publicPageContent[locale]["about-us"]);
		expect(text).not.toContain("Football Talent Network");
		expect(publicPageContent[locale]["about-us"].description).toStartWith(
			"NFE ",
		);
	});
}
