import { expect, test } from "bun:test";
import { batched } from "../src/lib/batched";
import { optimisticFollow } from "../src/lib/follow-contract";
import {
	FOLLOW_BATCH,
	validateFollowAmong,
	validateFollowList,
	validateFollowState,
	validateFollowTarget,
} from "../src/lib/follow-input";

test("follow boundary rejects forged identity, role and non-boolean state", () => {
	for (const extra of [
		{ followerId: "A" },
		{ userId: "A" },
		{ role: "admin" },
		{ following: "false" },
		{ permissions: [] },
	])
		expect(
			validateFollowState({ id: "B", following: true, ...extra }).valid,
		).toBe(false);
	for (const id of ["", "../private", "x".repeat(37)])
		expect(validateFollowTarget({ id }).valid).toBe(false);
	expect(validateFollowState({ id: "B", following: false })).toEqual({
		valid: true,
		data: { id: "B", following: false },
	});
});
test("private list accepts no foreign owner and bounds its cursor", () => {
	expect(
		validateFollowList({ direction: "following", userId: "B" }).valid,
	).toBe(false);
	expect(
		validateFollowList({ direction: "followers", cursor: "../../secret" })
			.valid,
	).toBe(false);
	expect(validateFollowList({ direction: "followers" })).toEqual({
		valid: true,
		data: { direction: "followers", cursor: null },
	});
});
test("optimistic desired-state counters are idempotent and reversible", () => {
	const original = {
		targetId: "B",
		viewerId: "A",
		following: false,
		followers: 4,
		followings: 3,
	};
	const following = optimisticFollow(original, true);
	expect(following).toEqual({ ...original, following: true, followers: 5 });
	expect(optimisticFollow(following, true)).toEqual(following);
	expect(optimisticFollow(following, false)).toEqual(original);
	expect(original.followers).toBe(4);
});
test("row states are read by a bounded list of ids only", () => {
	expect(validateFollowAmong({ ids: ["A", "B"] }).valid).toBe(true);
	for (const input of [
		{ ids: [] },
		{ ids: ["../private"] },
		{ ids: Array.from({ length: FOLLOW_BATCH + 1 }, (_, i) => `p${i}`) },
		{ ids: ["A"], followerId: "B" },
	])
		expect(validateFollowAmong(input).valid).toBe(false);
});
test("rows shown together share one read, split at the batch size", async () => {
	const reads: string[][] = [],
		read = batched(async (ids) => {
			reads.push(ids);
			return ids.length;
		}, 2);
	expect(await Promise.all(["A", "B", "A", "C"].map(read))).toEqual([
		2, 2, 2, 1,
	]);
	expect(reads).toEqual([["A", "B"], ["C"]]);
	await read("A");
	expect(reads.at(-1)).toEqual(["A"]);
});
test("a failed read rejects its rows and the next one starts again", async () => {
	let fail = true;
	const read = batched(async (ids) => {
		if (fail) throw new Error("unavailable");
		return ids;
	}, 2);
	expect(read("A")).rejects.toThrow("unavailable");
	await Promise.resolve();
	await new Promise((resolve) => setTimeout(resolve, 5));
	fail = false;
	expect(await read("A")).toEqual(["A"]);
});
