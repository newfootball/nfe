import { expect, test } from "bun:test";
import { mixExplore } from "../src/lib/explore-rank";
import type { ExploreUser, PublicPost } from "../src/lib/feed-contract";

const now = Date.parse("2026-11-15T12:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
const post = (id: string, h: number, likes: number, match = false) =>
	({
		id,
		createdAt: hoursAgo(h),
		publishedAt: hoursAgo(h),
		match: match
			? { opponent: "OM", scoreFor: 2, scoreAgainst: 1, minute: 70 }
			: null,
		_count: { likes, comments: 0 },
	}) as unknown as PublicPost;
const user = (id: string, followeds: number) =>
	({ id, _count: { posts: 0, followeds } }) as unknown as ExploreUser;

const posts = [
	post("old-viral", 72, 500),
	post("fresh", 1, 10),
	post("mid", 10, 40),
	post("new", 0.5, 0),
];
const users = [user("u1", 5), user("u2", 9000)];
const ids = (sort: "for-you" | "recent" | "popular") =>
	mixExplore(users, posts, sort, now).map((item) => item.id);

test("recent orders posts newest first with a person every 4 posts", () => {
	expect(ids("recent")).toEqual([
		"new",
		"fresh",
		"mid",
		"old-viral",
		"u1",
		"u2",
	]);
});

test("popular merges people and posts by normalised score", () => {
	expect(ids("popular").slice(0, 2).sort()).toEqual(["old-viral", "u2"]);
	expect(ids("popular").at(-1)).toBe("new");
});

test("for you favours fresh engagement over old popularity", () => {
	const order = ids("for-you");
	expect(order[0]).toBe("fresh");
	expect(order.indexOf("old-viral")).toBeGreaterThan(order.indexOf("mid"));
	expect(order[3]).toBe("u1");
});

test("every item appears exactly once", () => {
	for (const sort of ["for-you", "recent", "popular"] as const)
		expect(new Set(ids(sort)).size).toBe(posts.length + users.length);
});
