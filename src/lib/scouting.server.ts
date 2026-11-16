import { isAccountActive } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { Query } from "node-appwrite";
import { AuthFailure, boundary, identity } from "./auth-context.server";
import {
	authorFields,
	feedCounts,
	feedList,
	publicReadConnection,
} from "./feed.server";
import { authorDTO, type ExploreUser } from "./feed-contract";
import {
	canScout,
	SCOUTING_PAGE_SIZE,
	type ScoutingRequest,
} from "./scouting-input";

export type ScoutingPage = { users: ExploreUser[]; hasNext: boolean };
export function readScouting(input: ScoutingRequest) {
	return boundary(async (): Promise<ScoutingPage> => {
		const { viewer } = await identity();
		const c = publicReadConnection();
		const [own] = await feedList(c, c.publicDB, "profiles", [
			Query.equal("$id", viewer.id),
			Query.select(["$id", "userType"]),
			Query.limit(1),
		]);
		if (!canScout(own?.userType, viewer.role === "admin"))
			throw new AuthFailure("forbidden");
		const queries = [
			Query.equal("isOnboarded", true),
			Query.equal("userType", "PLAYER"),
			Query.distanceLessThan(
				"cityLocation",
				[input.lon, input.lat],
				input.radius * 1000,
				true,
			),
			Query.notEqual("$id", viewer.id),
			Query.orderDesc("createdAt"),
			Query.orderDesc("$id"),
			Query.limit(SCOUTING_PAGE_SIZE + 1),
			Query.offset((input.page - 1) * SCOUTING_PAGE_SIZE),
			Query.select(authorFields),
		];
		if (input.position)
			queries.push(Query.contains("position", [input.position]));
		if (input.level) queries.push(Query.equal("level", input.level));
		if (input.open) queries.push(Query.equal("isOpen", true));
		const rows = await feedList(c, c.publicDB, "profiles", queries);
		const page = rows.slice(0, SCOUTING_PAGE_SIZE);
		const active = await Promise.all(page.map((r) => isAccountActive(r.$id)));
		const kept = page.filter((_r, i) => active[i]);
		const ids = kept.map((r) => r.$id);
		const [posts, followers] = await Promise.all([
			feedCounts(c, c.publicDB, "posts", "userId", ids, [
				Query.equal("status", "PUBLISHED"),
			]),
			feedCounts(c, c.publicDB, "follows", "followingId", ids),
		]);
		return {
			users: kept.map((row) => ({
				...authorDTO(row),
				_count: {
					posts: posts.get(row.$id) ?? 0,
					followeds: followers.get(row.$id) ?? 0,
				},
			})),
			hasNext: rows.length > SCOUTING_PAGE_SIZE,
		};
	});
}
