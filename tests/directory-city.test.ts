import { expect, test } from "bun:test";
import { cityFilter } from "../src/lib/directory.server";
import { CITY_PLACE_IDS, DIRECTORY_CITIES } from "../src/lib/directory-catalog";

test("every directory city maps to an OpenStreetMap place id", () => {
	for (const city of DIRECTORY_CITIES)
		expect(CITY_PLACE_IDS[city]).toMatch(/^[NWR][1-9]\d*$/);
});

test("city pages match the place id, or free text for profiles without one", () => {
	expect(JSON.parse(cityFilter("paris"))).toEqual({
		method: "or",
		values: [
			{ method: "equal", attribute: "cityId", values: ["R71525"] },
			{
				method: "and",
				values: [
					{ method: "isNull", attribute: "cityId" },
					{ method: "contains", attribute: "localisation", values: ["paris"] },
				],
			},
		],
	});
});
