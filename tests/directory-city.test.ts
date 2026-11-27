import { expect, test } from "bun:test";
import { AppwriteException } from "node-appwrite";
import {
	cityFilter,
	type DirectoryServices,
	directoryFirstPages,
	nonEmptyDirectoryPaths,
	readDirectoryWith,
} from "../src/lib/directory.server";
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

const schemaError = new AppwriteException(
	"Invalid query: Attribute not found in schema: cityId",
	400,
	"general_query_invalid",
);
const input = { type: "players", city: "paris", page: 1 } as const;

test("a city page without geo-v1 renders unavailable and reports the cause", async () => {
	const reported: unknown[] = [];
	const queries: string[][] = [];
	const result = await readDirectoryWith(
		input,
		() => ({
			db: {
				listRows: async (a: { queries: string[] }) => {
					queries.push(a.queries);
					throw schemaError;
				},
			} as unknown as DirectoryServices["db"],
			databaseId: "db",
			active: async () => true,
		}),
		(e) => void reported.push(e),
	);
	expect(result).toEqual({ users: [], hasNext: false, unavailable: true });
	expect(reported).toEqual([schemaError]);
	expect(queries).toHaveLength(1);
	expect(queries[0]).toContain(cityFilter("paris"));
});

test("a broken connection is reported as unavailable too", async () => {
	const reported: unknown[] = [];
	const result = await readDirectoryWith(
		input,
		() => {
			throw new Error("Feed unavailable");
		},
		(e) => void reported.push(e),
	);
	expect(result.unavailable).toBe(true);
	expect(reported).toHaveLength(1);
});

test("a city page lists active onboarded profiles", async () => {
	const row = (id: string) => ({
		$id: id,
		name: id,
		image: null,
		localisation: "Paris",
		userType: "PLAYER",
		position: [],
		isOnboarded: true,
		createdAt: "2026-11-15T00:00:00.000Z",
	});
	const rows = [row("u1"), row("u2")];
	const result = await readDirectoryWith(
		input,
		() => ({
			db: {
				listRows: async () => ({ rows, total: 0 }),
			} as unknown as DirectoryServices["db"],
			databaseId: "db",
			active: async (id) => id === "u1",
		}),
		() => {
			throw new Error("unexpected report");
		},
	);
	expect(result.unavailable).toBe(false);
	expect(result.hasNext).toBe(false);
	expect(result.users.map((u) => u.id)).toEqual(["u1"]);
});

test("every first directory page is checked, and only listed ones are kept", async () => {
	expect(directoryFirstPages()).toHaveLength(25);
	const user = { id: "u1" } as never;
	const paths = await nonEmptyDirectoryPaths(async (query) => ({
		users:
			query.type === "players" &&
			(!query.position || query.position === "striker") &&
			query.city !== "lyon"
				? [user]
				: [],
		hasNext: false,
		unavailable: false,
	}));
	expect(paths.has("/players")).toBe(true);
	expect(paths.has("/players/striker")).toBe(true);
	expect(paths.has("/players/city/paris")).toBe(true);
	expect(paths.has("/players/city/lyon")).toBe(false);
	expect(paths.has("/players/goalkeeper")).toBe(false);
	expect(paths.has("/clubs")).toBe(false);
	expect(paths.has("/recruiters")).toBe(false);
});

test("an unavailable directory is left out of the sitemap", async () => {
	const paths = await nonEmptyDirectoryPaths(async () => ({
		users: [],
		hasNext: false,
		unavailable: true,
	}));
	expect(paths.size).toBe(0);
});
