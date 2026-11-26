import { expect, test } from "bun:test";
import { emptyActions } from "../src/lib/feed-empty";
import { hasWeekStats } from "../src/lib/home-contract";

test("an empty feed points members to publishing and guests to sign-up", () => {
	expect(emptyActions({ surface: "feed", signedIn: true })).toEqual([
		"publish",
		"explore",
	]);
	expect(emptyActions({ surface: "feed", signedIn: false })).toEqual([
		"join",
		"explore",
	]);
});
test("an empty people tab asks members to complete their profile", () => {
	expect(emptyActions({ surface: "users", signedIn: true })).toEqual([
		"profile",
	]);
	expect(emptyActions({ surface: "users", signedIn: false })).toEqual(["join"]);
});
test("a filtered empty explore list offers to clear the search first", () => {
	expect(
		emptyActions({ surface: "top", signedIn: true, filtered: true }),
	).toEqual(["clear", "publish"]);
	expect(
		emptyActions({ surface: "posts", signedIn: false, filtered: true }),
	).toEqual(["clear", "join"]);
	expect(
		emptyActions({ surface: "users", signedIn: true, filtered: true }),
	).toEqual(["clear", "profile"]);
});
test("every empty surface has at least one call to action", () => {
	for (const surface of ["feed", "top", "users", "posts"] as const)
		for (const signedIn of [true, false])
			for (const filtered of [true, false])
				expect(
					emptyActions({ surface, signedIn, filtered }).length,
				).toBeGreaterThan(0);
});
test("the week scoreboard is hidden while every value is zero", () => {
	const zero = { posts: 0, views: 0, followers: 0, newFollowers: 0 };
	expect(hasWeekStats(zero)).toBe(false);
	expect(hasWeekStats({ ...zero, views: 1 })).toBe(true);
	expect(hasWeekStats({ ...zero, posts: 2 })).toBe(true);
	expect(hasWeekStats({ ...zero, followers: 3 })).toBe(true);
});
