import { describe, expect, test } from "bun:test";
import { backfillPlan, geoColumns } from "../scripts/geo-backfill";
import {
	decodePeopleCursor,
	type ExploreRequest,
	ExploreRequestSchema,
	encodePeopleCursor,
} from "../src/lib/feed-input";
import {
	CitySearchSchema,
	PlaceSchema,
	parsePhoton,
	photonUrl,
	rankPlaces,
} from "../src/lib/geo-contract";
import { EditProfileSchema, OnboardingSchema } from "../src/lib/profile-input";
import {
	canScout,
	parseSavedSearch,
	ScoutingRequestSchema,
} from "../src/lib/scouting-input";

const lyon = {
	id: "R120965",
	label: "Lyon, Auvergne-Rhône-Alpes, France",
	lon: 4.832,
	lat: 45.758,
	country: "FR",
};
const feature = (props: Record<string, unknown>, coords = [4.832, 45.758]) => ({
	type: "Feature",
	geometry: { type: "Point", coordinates: coords },
	properties: { osm_type: "R", osm_id: 120965, name: "Lyon", ...props },
});

describe("place contract", () => {
	test("accepts a place and rejects forged or out-of-range values", () => {
		expect(PlaceSchema.safeParse(lyon).success).toBe(true);
		for (const bad of [
			{ ...lyon, id: "X1" },
			{ ...lyon, id: "R0" },
			{ ...lyon, lon: 181 },
			{ ...lyon, lat: -91 },
			{ ...lyon, country: "fr" },
			{ ...lyon, label: "x" },
			{ ...lyon, extra: true },
		])
			expect(PlaceSchema.safeParse(bad).success).toBe(false);
	});
	test("city search needs 2 to 80 chars and a known locale", () => {
		expect(CitySearchSchema.safeParse({ q: "ly", locale: "fr" }).success).toBe(
			true,
		);
		expect(CitySearchSchema.safeParse({ q: " l ", locale: "fr" }).success).toBe(
			false,
		);
		expect(
			CitySearchSchema.safeParse({ q: "lyon", locale: "de" }).success,
		).toBe(false);
	});
});

describe("photon", () => {
	test("maps GeoJSON to labelled places and drops duplicates/malformed", () => {
		const places = parsePhoton({
			features: [
				feature({
					state: "Auvergne-Rhône-Alpes",
					country: "France",
					countrycode: "fr",
				}),
				feature({ state: "Auvergne-Rhône-Alpes", country: "France" }),
				feature({ osm_id: 2, name: undefined }),
				feature({ osm_id: 3 }, [999, 0]),
				{ nonsense: true },
			],
		});
		expect(places).toEqual(
			[lyon].map((p) => ({ ...p, lon: 4.832, lat: 45.758 })),
		);
		expect(parsePhoton(null)).toEqual([]);
	});
	test("ranks the preferred country first and keeps upstream order", () => {
		const city = (osm_id: number, state: string, countrycode: string) =>
			feature({ osm_id, name: "Nice", state, countrycode });
		const features = [
			city(1, "California", "us"),
			city(2, "Provence-Alpes-Côte d'Azur", "fr"),
			city(3, "Dakar", "sn"),
			city(4, "Bretagne", "fr"),
		];
		const ranked = parsePhoton({ features }, 3, "FR");
		expect(ranked.map((p) => p.id)).toEqual(["R2", "R4", "R1"]);
		expect(parsePhoton({ features }).map((p) => p.id)).toEqual([
			"R1",
			"R2",
			"R3",
			"R4",
		]);
		const places = parsePhoton({ features });
		expect(rankPlaces(places, "SN").map((p) => p.id)).toEqual([
			"R3",
			"R1",
			"R2",
			"R4",
		]);
		expect(rankPlaces(places, "DE")).toEqual(places);
	});
	test("builds a bounded place-only query", () => {
		const url = photonUrl(
			"https://photon.example",
			{ q: "Lyon", locale: "en" },
			5,
		);
		expect(url.pathname).toBe("/api/");
		expect(url.searchParams.get("q")).toBe("Lyon");
		expect(url.searchParams.get("lang")).toBe("en");
		expect(url.searchParams.get("limit")).toBe("5");
		expect(url.searchParams.getAll("osm_tag")).toEqual([
			"place:city",
			"place:town",
			"place:village",
		]);
	});
});

describe("profile place", () => {
	const edit = {
		name: "Unique",
		biography: null,
		localisation: lyon.label,
		fullName: null,
		birthday: null,
		position: [],
		foot: [],
		license: null,
		clubSize: null,
		clubPosition: null,
	};
	test("onboarding place is optional and validated", () => {
		const base = {
			name: "Public name",
			city: "Lyon",
			biography: "",
			userType: "USER",
		};
		expect(OnboardingSchema.parse(base)).toMatchObject({ place: null });
		expect(OnboardingSchema.safeParse({ ...base, place: lyon }).success).toBe(
			true,
		);
		expect(
			OnboardingSchema.safeParse({ ...base, place: { ...lyon, lat: 200 } })
				.success,
		).toBe(false);
	});
	test("edit place must match the stored label", () => {
		expect(EditProfileSchema.safeParse({ ...edit, place: lyon }).success).toBe(
			true,
		);
		expect(EditProfileSchema.safeParse({ ...edit, place: null }).success).toBe(
			true,
		);
		expect(
			EditProfileSchema.safeParse({
				...edit,
				localisation: "Paris",
				place: lyon,
			}).success,
		).toBe(false);
	});
});

describe("scouting and explore filters", () => {
	test("only verified recruiters, clubs and admins can scout", () => {
		expect(canScout("RECRUITER", "VERIFIED", false)).toBe(true);
		expect(canScout("CLUB", "VERIFIED", false)).toBe(true);
		expect(canScout("PLAYER", null, true)).toBe(true);
		for (const state of ["PENDING", "REJECTED", null, undefined])
			expect(canScout("RECRUITER", state, false)).toBe(false);
		for (const type of ["PLAYER", "COACH", "USER", undefined])
			expect(canScout(type, "VERIFIED", false)).toBe(false);
	});
	test("scouting request bounds radius, page and position", () => {
		const base = { city: lyon.id, lon: lyon.lon, lat: lyon.lat };
		expect(ScoutingRequestSchema.parse(base)).toMatchObject({
			radius: 50,
			page: 1,
		});
		expect(
			ScoutingRequestSchema.parse({ ...base, level: "REGIONAL", open: true }),
		).toMatchObject({ level: "REGIONAL", open: true });
		for (const bad of [
			{ ...base, radius: 30 },
			{ ...base, page: 51 },
			{ ...base, position: "ADMIN" },
			{ ...base, level: "WORLD" },
			{ ...base, open: false },
			{ ...base, lon: -200 },
			{ ...base, extra: 1 },
			{ ...base, foot: "BOTH" },
			{ ...base, minAge: 14 },
			{ ...base, maxAge: 61 },
			{ ...base, minAge: 25, maxAge: 18 },
		])
			expect(ScoutingRequestSchema.safeParse(bad).success).toBe(false);
		expect(
			ScoutingRequestSchema.parse({
				...base,
				foot: "LEFT",
				minAge: 18,
				maxAge: 18,
			}),
		).toMatchObject({ foot: "LEFT", minAge: 18, maxAge: 18 });
	});
	test("searches saved below the minimum age survive at the new floor", () => {
		const query = { city: "R1", lon: 2, lat: 48, radius: 50, label: "Paris" };
		const parse = (extra: object) =>
			parseSavedSearch(JSON.stringify({ ...query, ...extra }));
		expect(parse({ minAge: 14, maxAge: 14 })).toMatchObject({
			minAge: 15,
			maxAge: 15,
		});
		expect(parse({ minAge: 20 })).toMatchObject({ minAge: 20 });
		expect(parse({ radius: 3 })).toBe(null);
		for (const bad of ["null", "{", "3"])
			expect(parseSavedSearch(bad)).toBe(null);
	});
	test("scouting request accepts no city but not a partial location", () => {
		expect(ScoutingRequestSchema.parse({})).toMatchObject({
			radius: 50,
			page: 1,
		});
		for (const partial of [
			{ city: lyon.id },
			{ lon: lyon.lon, lat: lyon.lat },
			{ city: lyon.id, lon: lyon.lon },
		])
			expect(ScoutingRequestSchema.safeParse(partial).success).toBe(false);
	});
	test("explore city filter accepts only a place id", () => {
		expect(
			ExploreRequestSchema.safeParse({ tab: "users", city: lyon.id }).success,
		).toBe(true);
		expect(
			ExploreRequestSchema.safeParse({ tab: "users", type: "CLUB" }).success,
		).toBe(true);
		expect(
			ExploreRequestSchema.safeParse({ tab: "users", type: "ADMIN" }).success,
		).toBe(false);
		expect(
			ExploreRequestSchema.safeParse({ tab: "users", city: "Lyon" }).success,
		).toBe(false);
	});
});

describe("explore account type", () => {
	test("keeps people cursors bound to the type they came from", () => {
		const club: ExploreRequest = {
			q: "",
			tab: "users",
			type: "CLUB",
			cursor: null,
		};
		const cursor = encodePeopleCursor(club, "2027-01-02T10:00:00.000Z", "a");
		expect(decodePeopleCursor({ ...club, cursor })?.id).toBe("a");
		for (const type of ["PLAYER", undefined] as const)
			expect(() => decodePeopleCursor({ ...club, type, cursor })).toThrow();
	});
});

describe("backfill", () => {
	test("groups distinct texts of ungeolocated profiles only", () => {
		const plan = backfillPlan([
			{ $id: "a", localisation: " Lyon " },
			{ $id: "b", localisation: "lyon" },
			{ $id: "c", localisation: "Paris", cityId: "R7444" },
			{ $id: "d", localisation: "x" },
			{ $id: "e", localisation: null },
		]);
		expect([...plan]).toEqual([["lyon", ["a", "b"]]]);
	});
	test("writes geo columns as [lon, lat] without touching the text", () => {
		expect(geoColumns(lyon)).toEqual({
			cityId: lyon.id,
			cityCountry: "FR",
			cityLocation: [lyon.lon, lyon.lat],
		});
	});
});
