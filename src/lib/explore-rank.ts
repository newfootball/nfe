import type { ExploreUser, PublicPost } from "./feed-contract";

export const exploreSorts = ["for-you", "recent", "popular"] as const;
export type ExploreSort = (typeof exploreSorts)[number];
export type ExploreItem =
	| { kind: "user"; id: string; user: ExploreUser }
	| { kind: "post"; id: string; post: PublicPost };

const HOUR = 3_600_000;
const postAt = (p: PublicPost) => Date.parse(p.publishedAt ?? p.createdAt);
const engagement = (p: PublicPost) => p._count.likes + 3 * p._count.comments;
const reach = (u: ExploreUser) => u._count.followeds + 5 * u._count.posts;
const hot = (p: PublicPost, now: number) =>
	(engagement(p) + 1 + (p.match ? 5 : 0)) /
	(Math.max(0, now - postAt(p)) / HOUR + 2) ** 1.5;

function interleave(
	posts: PublicPost[],
	users: ExploreUser[],
	every: number,
): ExploreItem[] {
	const out: ExploreItem[] = [];
	let u = 0;
	posts.forEach((post, i) => {
		out.push({ kind: "post", id: post.id, post });
		if ((i + 1) % every === 0 && u < users.length)
			out.push({ kind: "user", id: users[u]!.id, user: users[u++]! });
	});
	for (; u < users.length; u++)
		out.push({ kind: "user", id: users[u]!.id, user: users[u]! });
	return out;
}

export function mixExplore(
	users: ExploreUser[],
	posts: PublicPost[],
	sort: ExploreSort,
	now: number,
): ExploreItem[] {
	if (sort === "recent")
		return interleave(
			[...posts].sort((a, b) => postAt(b) - postAt(a)),
			users,
			4,
		);
	if (sort === "popular") {
		const top = (values: number[]) => Math.max(1, ...values);
		const pMax = top(posts.map(engagement)),
			uMax = top(users.map(reach));
		const items: [number, ExploreItem][] = [
			...posts.map((post): [number, ExploreItem] => [
				engagement(post) / pMax,
				{ kind: "post", id: post.id, post },
			]),
			...users.map((user): [number, ExploreItem] => [
				reach(user) / uMax,
				{ kind: "user", id: user.id, user },
			]),
		];
		return items.sort((a, b) => b[0] - a[0]).map(([, item]) => item);
	}
	return interleave(
		[...posts].sort((a, b) => hot(b, now) - hot(a, now)),
		users,
		3,
	);
}
