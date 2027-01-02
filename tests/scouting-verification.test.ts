import { describe, expect, mock, test } from "bun:test";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { AuthFailure } = await import("../src/lib/auth-context.server");
const { scoutedPlayerIds } = await import("../src/lib/scouting.server");
const { geoPatch, locationPermissions, scoutingDetails } = await import(
	"../src/lib/profile-db.server"
);
const { publicProfile } = await import("../src/lib/profile-contract");
const { scoutAccess, SavedSearchSchema, ScoutingRequestSchema } = await import(
	"../src/lib/scouting-input"
);
const migration = await import("../scripts/scouting-migration");

const input = {
	city: "R1",
	lon: 4.83,
	lat: 45.76,
	radius: 50 as const,
	page: 1,
	position: undefined,
};
function reader(userType: string, scoutVerification: string | null) {
	const tables: string[] = [];
	const read = async (tableId: string) => {
		tables.push(tableId);
		if (tableId === "profiles") return [{ $id: "me", userType }];
		if (tableId === "private_profiles")
			return [{ $id: "me", scoutVerification }];
		return [{ $id: "p1" }];
	};
	return { tables, read: read as never };
}
const member = { id: "me", name: "Me", role: "member" as const };

describe("scouting access", () => {
	test("scoutAccess maps verification states", () => {
		expect(scoutAccess("RECRUITER", "VERIFIED", false)).toBe("allowed");
		expect(scoutAccess("CLUB", null, false)).toBe("pending");
		expect(scoutAccess("CLUB", "PENDING", false)).toBe("pending");
		expect(scoutAccess("RECRUITER", "REJECTED", false)).toBe("rejected");
		expect(scoutAccess("PLAYER", "VERIFIED", false)).toBe("forbidden");
		expect(scoutAccess("PLAYER", null, true)).toBe("allowed");
	});
	for (const state of ["PENDING", "REJECTED", null])
		test(`unverified recruiter (${state}) is refused before any location read`, async () => {
			const r = reader("RECRUITER", state);
			const error = await scoutedPlayerIds(member, input, r.read).catch(
				(e) => e,
			);
			expect(error).toBeInstanceOf(AuthFailure);
			expect(error.reason).toBe("forbidden");
			expect(r.tables).not.toContain("profile_locations");
		});
	test("verified club reads coordinates from profile_locations only", async () => {
		const r = reader("CLUB", "VERIFIED");
		expect(await scoutedPlayerIds(member, input, r.read)).toEqual({
			ids: ["p1"],
			hasNext: false,
		});
		expect(r.tables.at(-1)).toBe("profile_locations");
	});
	test("foot and age filters query the location row", async () => {
		const queries: string[][] = [];
		const read = async (tableId: string, q: string[]) => {
			if (tableId === "profile_locations") queries.push(q);
			return tableId === "profiles" ? [{ $id: "me", userType: "CLUB" }] : [];
		};
		await scoutedPlayerIds(
			{ ...member, role: "admin" },
			{ ...input, foot: "LEFT", minAge: 18, maxAge: 21 },
			read as never,
		);
		const year = new Date().getUTCFullYear();
		const sent = queries[0]?.join("\n") ?? "";
		expect(sent).toContain('"attribute":"foot"');
		expect(sent).toContain(`"values":[${year - 22}]`);
		expect(sent).toContain(`"values":[${year - 18}]`);
	});
	test("without a city, recent open players come from public profiles", async () => {
		const sent: { tableId: string; q: string }[] = [];
		const read = async (tableId: string, q: string[]) => {
			sent.push({ tableId, q: q.join("\n") });
			if (tableId === "profiles" && q.some((x) => x.includes('"isOpen"')))
				return Array.from({ length: 21 }, (_v, i) => ({ $id: `p${i}` }));
			return [{ $id: "me", userType: "CLUB" }];
		};
		const previous = process.env.START_HIDDEN_ACCOUNT_IDS;
		process.env.START_HIDDEN_ACCOUNT_IDS = "smoke";
		const result = await scoutedPlayerIds(
			{ ...member, role: "admin" },
			{
				radius: 50,
				page: 2,
				position: "STRIKER",
				level: "REGIONAL",
				minAge: 18,
			},
			read as never,
		).finally(() => {
			if (previous === undefined) delete process.env.START_HIDDEN_ACCOUNT_IDS;
			else process.env.START_HIDDEN_ACCOUNT_IDS = previous;
		});
		expect(result.ids).toHaveLength(20);
		expect(result.hasNext).toBe(true);
		expect(sent.map((s) => s.tableId)).not.toContain("profile_locations");
		const q = sent.at(-1)?.q ?? "";
		expect(sent.at(-1)?.tableId).toBe("profiles");
		expect(q).not.toContain("distanceLessThan");
		expect(q).toContain('"attribute":"isOpen","values":[true]');
		expect(q).toContain('"attribute":"isOnboarded","values":[true]');
		expect(q).toContain('"attribute":"userType","values":["PLAYER"]');
		expect(q).toContain('"method":"orderDesc","attribute":"createdAt"');
		expect(q).toContain('"attribute":"$id","values":["smoke"]');
		expect(q).toContain('"attribute":"$id","values":["me"]');
		expect(q).toContain('"method":"offset","values":[20]');
		expect(q).toContain('"attribute":"position"');
		expect(q).toContain('"attribute":"level"');
		expect(q).toContain('"attribute":"birthYear"');
	});
	test("with a city, the radius search stays on profile_locations", async () => {
		const sent: { tableId: string; q: string }[] = [];
		const read = async (tableId: string, q: string[]) => {
			sent.push({ tableId, q: q.join("\n") });
			return tableId === "profiles" ? [{ $id: "me", userType: "CLUB" }] : [];
		};
		await scoutedPlayerIds({ ...member, role: "admin" }, input, read as never);
		expect(sent.at(-1)?.tableId).toBe("profile_locations");
		expect(sent.at(-1)?.q).toContain("distanceLessThan");
		expect(sent.at(-1)?.q).not.toContain('"attribute":"isOpen"');
	});
	test("physical filters only query the opted-in copies, with and without a city", async () => {
		const physical = {
			minSize: 170,
			maxSize: 190,
			minWeight: 60,
			maxWeight: 80,
			gender: "female" as const,
			contract: "PRO" as const,
			licensed: false,
		};
		for (const place of [input, { radius: 50 as const, page: 1 }]) {
			const sent: { tableId: string; q: string }[] = [];
			const read = async (tableId: string, q: string[]) => {
				sent.push({ tableId, q: q.join("\n") });
				return [{ $id: "me", userType: "CLUB" }];
			};
			await scoutedPlayerIds(
				{ ...member, role: "admin" },
				{ ...place, ...physical },
				read as never,
			);
			const last = sent.at(-1);
			expect(last?.tableId).toBe("profile_locations");
			for (const part of [
				'"method":"greaterThanEqual","attribute":"size","values":[170]',
				'"method":"lessThanEqual","attribute":"size","values":[190]',
				'"method":"greaterThanEqual","attribute":"weight","values":[60]',
				'"method":"lessThanEqual","attribute":"weight","values":[80]',
				'"attribute":"gender","values":["female"]',
				'"attribute":"contract","values":["PRO"]',
				'"attribute":"licensed","values":[false]',
				'"attribute":"userType","values":["PLAYER"]',
			])
				expect(last?.q).toContain(part);
			expect(last?.q).not.toContain("isOnboarded");
			expect(last?.q.includes("distanceLessThan")).toBe("city" in place);
			expect(last?.q.includes('"attribute":"isOpen"')).toBe(!("city" in place));
		}
	});
	test("inverted physical ranges are refused and the longest search fits its column", () => {
		const parse = (v: object) =>
			ScoutingRequestSchema.safeParse({ radius: 50, page: 1, ...v }).success;
		expect(parse({ minSize: 170, maxSize: 170 })).toBe(true);
		for (const bad of [
			{ minSize: 180, maxSize: 170 },
			{ minWeight: 80, maxWeight: 70 },
			{ minSize: 99 },
			{ maxWeight: 151 },
			{ contract: "FEDERAL" },
			{ licensed: "true" },
		])
			expect(parse(bad)).toBe(false);
		const search = {
			city: `N${"9".repeat(19)}`,
			lon: -179.1234567890123,
			lat: -89.12345678901234,
			radius: 100,
			position: "DEFENSIVE_MIDFIELDER",
			level: "REGIONAL",
			open: true,
			foot: "RIGHT",
			minAge: 15,
			maxAge: 60,
			minSize: 100,
			maxSize: 230,
			minWeight: 100,
			maxWeight: 150,
			gender: "female",
			contract: "AMATEUR",
			licensed: false,
			label: '"'.repeat(255),
		};
		const saved = SavedSearchSchema.safeParse({ name: "n", search });
		expect(saved.error?.issues ?? []).toEqual([]);
		expect(saved.data?.search).toEqual(search as never);
		expect(JSON.stringify(saved.data?.search).length).toBeLessThan(1000);
	});
	test("admins scout without a verification row", async () => {
		const r = reader("PLAYER", null);
		await scoutedPlayerIds({ ...member, role: "admin" }, input, r.read);
		expect(r.tables).not.toContain("private_profiles");
		expect(r.tables).toContain("profile_locations");
	});
});

describe("coordinates are not world-readable", () => {
	test("public profile rows never receive coordinates", () => {
		const place = {
			id: "R1",
			label: "Lyon",
			lon: 4.83,
			lat: 45.76,
			country: "FR",
		};
		expect(geoPatch(place)).toEqual({
			cityId: "R1",
			cityCountry: "FR",
			cityLocation: null,
		});
	});
	test("location rows are readable by owner and admins only", () => {
		for (const permissions of [
			locationPermissions("u1"),
			migration.locationPermissions("u1"),
		]) {
			expect(permissions).toEqual(['read("user:u1")', 'read("label:admin")']);
			expect(permissions.join()).not.toContain("any");
		}
	});
	test("public DTO exposes the city name and badge, never coordinates", () => {
		const dto = publicProfile({
			$id: "u1",
			image: null,
			userType: "CLUB",
			localisation: "Lyon",
			cityLocation: [4.83, 45.76],
			verifiedAt: "2026-11-16T00:00:00.000Z",
		});
		expect(dto.localisation).toBe("Lyon");
		expect(dto.verified).toBe(true);
		expect(JSON.stringify(dto)).not.toContain("45.76");
		expect(
			publicProfile({
				$id: "u2",
				image: null,
				userType: "PLAYER",
				verifiedAt: "x",
			}).verified,
		).toBe(false);
	});
});

describe("searchable player details", () => {
	const details = {
		size: 171,
		weight: 63,
		gender: "female",
		contract: "AMATEUR",
		license: "LIC-123",
		scoutVisibleAt: "2027-01-02T00:00:00.000Z",
	};
	const none = {
		size: null,
		weight: null,
		gender: null,
		contract: null,
		licensed: null,
	};
	test("only opted-in players are copied, without the licence number", () => {
		const copied = scoutingDetails("PLAYER", details);
		expect(copied).toEqual({
			size: 171,
			weight: 63,
			gender: "female",
			contract: "AMATEUR",
			licensed: true,
		});
		expect(JSON.stringify(copied)).not.toContain("LIC-123");
		expect(
			scoutingDetails("PLAYER", { ...details, scoutVisibleAt: null }),
		).toEqual(none);
		for (const type of ["CLUB", "COACH", "RECRUITER", "USER"])
			expect(scoutingDetails(type, details)).toEqual(none);
	});
	test("imported values outside the contract stay out of the search", () => {
		expect(
			scoutingDetails("PLAYER", {
				scoutVisibleAt: details.scoutVisibleAt,
				contract: "FEDERAL",
				gender: "",
				license: "",
			}),
		).toEqual({ ...none, licensed: false });
	});
});
describe("scouting migration", () => {
	test("copy removes stale rows but spares opted-in players without a city", async () => {
		const tables: Record<string, object[]> = {
			profiles: ["stale", "optedIn"].map(($id) => ({
				$id,
				userType: "PLAYER",
				clubFolded: null,
			})),
			profile_locations: [
				{ $id: "stale", licensed: null },
				{ $id: "optedIn", licensed: false },
			],
		};
		const deleted: string[] = [];
		const db = {
			listRows: async ({ tableId }: { tableId: string }) => ({
				rows: tables[tableId] ?? [],
			}),
			deleteRow: async ({ rowId }: { rowId: string }) => deleted.push(rowId),
		};
		const counts = await migration.copy(db as never, "db", true);
		expect(deleted).toEqual(["stale"]);
		expect(counts.removed).toBe(1);
	});
	test("searchable club names come from the public row only", () => {
		const clubs = new Map([["c1", { $id: "c1", name: "Étoile FC" }]]);
		const fold = (row: object) =>
			migration.publicClubFold({ $id: "u1", ...row }, clubs);
		expect(fold({ clubName: "Évian", clubId: "c1" })).toBe("evian");
		expect(fold({ clubName: null, clubId: "c1" })).toBe("etoile fc");
		expect(fold({ clubName: null, clubId: "gone" })).toBe(null);
		expect(fold({ clubName: null, clubId: null })).toBe(null);
	});
	test("copies coordinates with the owner's search fields", () => {
		const profile = {
			$id: "u1",
			cityLocation: [4.83, 45.76],
			userType: "PLAYER",
			position: ["STRIKER"],
			level: "NATIONAL",
			isOpen: true,
			foot: ["LEFT"],
			birthYear: 2004,
			createdAt: "2026-01-01T00:00:00.000Z",
		};
		const data = migration.locationData(profile);
		expect(data).toEqual({
			cityLocation: [4.83, 45.76],
			userType: "PLAYER",
			position: ["STRIKER"],
			level: "NATIONAL",
			isOpen: true,
			foot: ["LEFT"],
			birthYear: 2004,
			createdAt: "2026-01-01T00:00:00.000Z",
		});
		expect(migration.locationData({ $id: "u2", cityLocation: null })).toBe(
			null,
		);
		expect(migration.sameLocation({ $id: "u1", ...data }, data as never)).toBe(
			true,
		);
		expect(
			migration.sameLocation(
				{ $id: "u1", ...data, userType: "COACH" },
				data as never,
			),
		).toBe(false);
		expect(
			migration.sameLocation({ $id: "u1", ...data, foot: [] }, data as never),
		).toBe(false);
	});
	test("existing recruiters and clubs default to pending", () => {
		const details = { $id: "u1", scoutVerification: null };
		expect(
			migration.needsPending({ $id: "u1", userType: "RECRUITER" }, details),
		).toBe(true);
		expect(
			migration.needsPending({ $id: "u1", userType: "CLUB" }, details),
		).toBe(true);
		expect(
			migration.needsPending({ $id: "u1", userType: "PLAYER" }, details),
		).toBe(false);
		expect(
			migration.needsPending(
				{ $id: "u1", userType: "CLUB" },
				{ $id: "u1", scoutVerification: "VERIFIED" },
			),
		).toBe(false);
	});
});
