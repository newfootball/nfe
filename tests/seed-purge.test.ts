import { expect, mock, test } from "bun:test";
import {
	approve,
	keyedByAccount,
	OWNER_PROFILE_NAME,
	ownedRows,
	type PlanInput,
	planPurge,
	type SeedPost,
	type SeedProfile,
} from "../scripts/seed-purge";

mock.module("@tanstack/react-start/server-only", () => ({}));

const at = (seconds: number) =>
	new Date(Date.UTC(2025, 0, 10) + seconds * 1000).toISOString();

function world(seedCount = 3) {
	const profiles: SeedProfile[] = [
		{ $id: "admin", name: "Admin", createdAt: at(0) },
		{ $id: "owner", name: OWNER_PROFILE_NAME, createdAt: at(-86_400 * 30) },
		{ $id: "member", name: "Real Member", createdAt: at(86_400 * 60) },
	];
	const posts: SeedPost[] = [
		{ $id: "a1", userId: "admin", createdAt: at(-86_400) },
		{ $id: "o1", userId: "owner", createdAt: at(86_400) },
		{ $id: "m1", userId: "member", createdAt: at(86_400 * 61) },
	];
	for (let i = 0; i < seedCount; i++) {
		profiles.push({ $id: `seed${i}`, name: `Fake ${i}`, createdAt: at(5 + i) });
		for (let j = 0; j < 3; j++)
			posts.push({
				$id: `s${i}p${j}`,
				userId: `seed${i}`,
				createdAt: at(-86_400 * (j + 1)),
			});
	}
	const input: PlanInput = {
		profiles,
		posts,
		accounts: [
			{ $id: "admin", labels: ["admin"], password: true },
			{ $id: "owner", labels: [], password: true },
			{ $id: "member", labels: [], password: false },
			...Array.from({ length: seedCount }, (_, i) => ({
				$id: `seed${i}`,
				labels: [],
				password: false,
			})),
		],
		expect: seedCount,
		gapMs: 120_000,
	};
	return input;
}

const counts = (input: PlanInput) => {
	const map = new Map<string, number>();
	for (const p of input.posts) map.set(p.userId, (map.get(p.userId) ?? 0) + 1);
	return map;
};

test("seed accounts need both marks and protected accounts are never planned", () => {
	const plan = planPurge(world());
	expect(plan.candidates).toEqual(["seed0", "seed1", "seed2"]);
	expect(plan.problems).toEqual([]);
	expect(plan.candidates).not.toContain("admin");
	expect(plan.candidates).not.toContain("owner");
	expect(plan.kept).toEqual([{ id: "admin", posts: 1 }]);
	expect(plan.burst?.size).toBe(4);
});

test("a protected account stays out even when it carries both marks", () => {
	const input = world();
	input.accounts = input.accounts.map((a) =>
		a.$id === "seed1" ? { ...a, password: true } : a,
	);
	const plan = planPurge({ ...input, expect: 2 });
	expect(plan.candidates).toEqual(["seed0", "seed2"]);
	expect(plan.protectedIds).toContain("seed1");
	expect(plan.problems).toEqual([]);
});

test("disagreeing marks, a wrong count or a missing owner profile block apply", () => {
	const lonely = world();
	lonely.profiles.push({
		$id: "late",
		name: "Late",
		createdAt: at(86_400 * 90),
	});
	lonely.posts.push({ $id: "l1", userId: "late", createdAt: at(86_400) });
	lonely.accounts.push({ $id: "late", labels: [], password: false });
	expect(planPurge(lonely).problems).toContain(
		"1 accounts carry only the time-travel mark",
	);

	const quiet = world();
	quiet.profiles.push({ $id: "quiet", name: "Quiet", createdAt: at(9) });
	quiet.accounts.push({ $id: "quiet", labels: [], password: false });
	expect(planPurge(quiet).problems).toContain(
		"1 accounts carry only the burst mark",
	);

	expect(planPurge({ ...world(), expect: 20 }).problems).toContain(
		"found 3 seed accounts, expected 20",
	);

	const orphan = world();
	orphan.profiles = orphan.profiles.filter((p) => p.$id !== "owner");
	expect(planPurge(orphan).problems.join()).toContain("resolves to 0 rows");

	const marked = world();
	marked.posts.push({
		$id: "o2",
		userId: "owner",
		createdAt: at(-86_400 * 60),
	});
	expect(planPurge(marked).problems.join()).toContain("carries a seed mark");
});

test("apply accepts only the reviewed plan, and a resumed run only for purged accounts", () => {
	const input = world();
	const fresh = planPurge(input);
	const reviewed = fresh.candidates;
	expect(approve(reviewed, fresh, counts(input))).toEqual([]);
	expect(approve(["seed0", "seed1"], fresh, counts(input))).toContain(
		"seed2 is a seed account missing from the plan",
	);
	expect(approve([...reviewed, "admin"], fresh, counts(input))).toContain(
		"admin is protected",
	);
	expect(approve([...reviewed, "member"], fresh, counts(input))).toContain(
		"member no longer carries the seed marks",
	);

	const resumed = world();
	resumed.posts = resumed.posts.filter((p) => p.userId !== "seed0");
	const after = planPurge(resumed);
	expect(after.candidates).toEqual(["seed1", "seed2"]);
	expect(approve(reviewed, after, counts(resumed))).toEqual([]);

	const halfway = world();
	halfway.posts = halfway.posts.filter(
		(p) => p.$id !== "s0p0" && p.$id !== "s0p1",
	);
	halfway.posts = halfway.posts.map((p) =>
		p.$id === "s0p2" ? { ...p, createdAt: at(86_400) } : p,
	);
	expect(approve(reviewed, planPurge(halfway), counts(halfway))).toContain(
		"seed0 carries only one seed mark",
	);
});

test("the purge covers every table the account deletion cascade cleans", async () => {
	const { cleanup } = await import("../src/lib/account-deletion-steps.server");
	const covered = new Set(
		ownedRows.map(([table, field]) => `${table}.${field}`),
	);
	for (const [table, field] of cleanup)
		expect(covered).toContain(`${table}.${field}`);
	for (const table of ["profiles", "private_profiles", "profile_locations"])
		expect(keyedByAccount).toContain(table as (typeof keyedByAccount)[number]);
});
