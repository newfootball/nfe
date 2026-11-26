import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Query } from "node-appwrite";
import { validateRuntimeEnv } from "../server/env";
import { parseHiddenAccounts } from "../server/hidden-accounts";
import {
	type DirectoryServices,
	readDirectoryWith,
} from "../src/lib/directory.server";
import {
	excludeHidden,
	hiddenAccounts,
	hiddenFromViewer,
	listable,
} from "../src/lib/listing-visibility.server";

test("hidden accounts parse as a deduplicated comma-separated id list", () => {
	expect(parseHiddenAccounts(undefined)).toEqual([]);
	expect(parseHiddenAccounts("  ")).toEqual([]);
	expect(parseHiddenAccounts("smoke1, smoke2,smoke1")).toEqual([
		"smoke1",
		"smoke2",
	]);
});

test("a malformed hidden account list fails closed", () => {
	for (const value of ["smoke1,,smoke2", "a b", "x".repeat(37), "-lead"])
		expect(parseHiddenAccounts(value)).toBeNull();
	expect(parseHiddenAccounts(Array(21).fill("a").join(","))).toBeNull();
	expect(() =>
		hiddenAccounts({ START_HIDDEN_ACCOUNT_IDS: "smoke1;smoke2" }),
	).toThrow("START_HIDDEN_ACCOUNT_IDS is malformed");
	const validated = validateRuntimeEnv({
		START_HIDDEN_ACCOUNT_IDS: "smoke1;smoke2",
	});
	expect(validated.ok).toBe(false);
	if (!validated.ok)
		expect(validated.problems.invalid.join()).toContain(
			"START_HIDDEN_ACCOUNT_IDS",
		);
});

test("listings exclude hidden owners in the query and in memory", () => {
	expect(excludeHidden("userId", ["smoke1", "smoke2"])).toEqual([
		Query.notEqual("userId", "smoke1"),
		Query.notEqual("userId", "smoke2"),
	]);
	expect(excludeHidden("userId", [])).toEqual([]);
	const rows = [{ userId: "smoke1" }, { userId: "real" }];
	expect(listable(rows, (r) => r.userId, ["smoke1"])).toEqual([
		{ userId: "real" },
	]);
	expect(listable(rows, (r) => r.userId, [])).toEqual(rows);
});

test("directory pages never query hidden profiles", async () => {
	const queries: string[][] = [];
	await readDirectoryWith(
		{ type: "players", page: 1 },
		() => ({
			db: {
				listRows: async (a: { queries: string[] }) => {
					queries.push(a.queries);
					return { rows: [] };
				},
			} as unknown as DirectoryServices["db"],
			databaseId: "db",
			active: async () => true,
			hidden: ["smoke1"],
		}),
		() => {},
	);
	expect(queries[0]).toContain(Query.notEqual("$id", "smoke1"));
});

test("every public listing module applies the shared hidden-account filter", async () => {
	const root = resolve(import.meta.dir, "../src/lib");
	const uses: Record<string, string[]> = {
		"feed.server.ts": [
			'excludeHidden("userId")',
			'excludeHidden("$id")',
			'Query.equal("userId", authorIds),\n\t\t...excludeHidden("userId")',
			'Query.notEqual("userId", excludeAuthor)] : []),\n\t\t...excludeHidden("userId")',
		],
		"home.server.ts": ["listable(await publishedById("],
		"directory.server.ts": ['excludeHidden("$id"', "hidden: hiddenAccounts()"],
		"sitemap.server.ts": ['excludeHidden("$id")', 'excludeHidden("userId")'],
		"scouting.server.ts": ['excludeHidden("$id")'],
	};
	for (const [file, needles] of Object.entries(uses)) {
		const source = await readFile(`${root}/${file}`, "utf8");
		for (const needle of needles) expect(source, file).toContain(needle);
	}
});

function owner(admin: boolean) {
	const calls = { noindex: 0, isAdmin: 0 };
	return {
		calls,
		services: {
			ids: ["smoke1"],
			isAdmin: async () => {
				calls.isAdmin++;
				return admin;
			},
			noindex: () => {
				calls.noindex++;
			},
		},
	};
}

test("a hidden account's pages are 404 for everyone but admins, and never indexed", async () => {
	const member = owner(false);
	expect(await hiddenFromViewer("smoke1", member.services)).toBe(true);
	expect(member.calls).toEqual({ noindex: 1, isAdmin: 1 });
	const admin = owner(true);
	expect(await hiddenFromViewer("smoke1", admin.services)).toBe(false);
	expect(admin.calls).toEqual({ noindex: 1, isAdmin: 1 });
	const other = owner(false);
	expect(await hiddenFromViewer("real", other.services)).toBe(false);
	expect(other.calls).toEqual({ noindex: 0, isAdmin: 0 });
});

test("post, profile and author feed loaders answer 404 for hidden accounts", async () => {
	const root = resolve(import.meta.dir, "../src/lib");
	const uses: Record<string, string[]> = {
		"feed.server.ts": [
			"(await hiddenFromViewer(String(row.userId)))",
			"input.authorId && (await hiddenFromViewer(input.authorId))",
		],
		"profile.server.ts": [
			"if (await hiddenFromViewer(input.data.id)) return null;",
		],
	};
	for (const [file, needles] of Object.entries(uses)) {
		const source = await readFile(`${root}/${file}`, "utf8");
		for (const needle of needles) expect(source, file).toContain(needle);
	}
});
