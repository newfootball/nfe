import { isAccountActive } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { Query } from "node-appwrite";
import {
	AuthFailure,
	boundary,
	identity,
	type Viewer,
} from "./auth-context.server";
import {
	authorFields,
	feedCounts,
	feedList,
	publicReadConnection,
} from "./feed.server";
import { authorDTO, type ExploreUser } from "./feed-contract";
import { excludeHidden } from "./listing-visibility.server";
import { birthYearRange } from "./profile-visibility";
import {
	SCOUTING_PAGE_SIZE,
	type ScoutingRequest,
	scoutAccess,
} from "./scouting-input";

type ScoutingPage = { users: ExploreUser[]; hasNext: boolean };
type Rows = Awaited<ReturnType<typeof feedList>>;
export type ScoutingReader = (
	tableId: string,
	queries: string[],
) => Promise<Rows>;
// Coordinates live in profile_locations, readable only with the server reader key.
// Access is decided before any location is read.
export async function requireScout(viewer: Viewer, read: ScoutingReader) {
	const admin = viewer.role === "admin";
	const [[own], [details]] = await Promise.all([
		read("profiles", [
			Query.equal("$id", viewer.id),
			Query.select(["$id", "userType"]),
			Query.limit(1),
		]),
		admin
			? Promise.resolve([])
			: read("private_profiles", [
					Query.equal("$id", viewer.id),
					Query.select(["$id", "scoutVerification"]),
					Query.limit(1),
				]),
	]);
	if (
		scoutAccess(own?.userType, details?.scoutVerification, admin) !== "allowed"
	)
		throw new AuthFailure("forbidden");
}
export async function scoutedPlayerIds(
	viewer: Viewer,
	input: ScoutingRequest,
	read: ScoutingReader,
) {
	await requireScout(viewer, read);
	const page = [
		Query.notEqual("$id", viewer.id),
		...excludeHidden("$id"),
		Query.orderDesc("createdAt"),
		Query.orderDesc("$id"),
		Query.limit(SCOUTING_PAGE_SIZE + 1),
		Query.offset((input.page - 1) * SCOUTING_PAGE_SIZE),
		Query.select(["$id"]),
	];
	const near =
		input.city !== undefined &&
		input.lon !== undefined &&
		input.lat !== undefined;
	// Only players open to opportunities are listed, with or without a city.
	const queries = near
		? [
				Query.equal("userType", "PLAYER"),
				Query.equal("isOpen", true),
				Query.distanceLessThan(
					"cityLocation",
					[input.lon, input.lat],
					input.radius * 1000,
					true,
				),
				...page,
			]
		: [
				Query.equal("userType", "PLAYER"),
				Query.equal("isOnboarded", true),
				Query.equal("isOpen", true),
				...page,
			];
	if (input.position)
		queries.push(Query.contains("position", [input.position]));
	if (input.level) queries.push(Query.equal("level", input.level));
	if (input.foot) queries.push(Query.contains("foot", [input.foot]));
	// Players hiding their age carry no birth year and drop out of age searches.
	const born = birthYearRange(input.minAge, input.maxAge);
	if (born.from !== undefined)
		queries.push(Query.greaterThanEqual("birthYear", born.from));
	if (born.to !== undefined)
		queries.push(Query.lessThanEqual("birthYear", born.to));
	const located = await read(near ? "profile_locations" : "profiles", queries);
	return {
		ids: located.slice(0, SCOUTING_PAGE_SIZE).map((r) => r.$id),
		hasNext: located.length > SCOUTING_PAGE_SIZE,
	};
}
// Public rows of open players in the given order, active accounts only, with their counts.
export async function scoutedUsers(
	c: ReturnType<typeof publicReadConnection>,
	pageIds: string[],
): Promise<ExploreUser[]> {
	const rows = pageIds.length
		? await feedList(c, c.publicDB, "profiles", [
				Query.equal("$id", pageIds),
				Query.equal("isOnboarded", true),
				Query.equal("userType", "PLAYER"),
				Query.equal("isOpen", true),
				Query.limit(pageIds.length),
				Query.select(authorFields),
			])
		: [];
	const byId = new Map(rows.map((r) => [r.$id, r]));
	const page = pageIds.flatMap((id) => byId.get(id) ?? []);
	const active = await Promise.all(page.map((r) => isAccountActive(r.$id)));
	const kept = page.filter((_r, i) => active[i]);
	const ids = kept.map((r) => r.$id);
	const [posts, followers] = await Promise.all([
		feedCounts(c, c.publicDB, "posts", "userId", ids, [
			Query.equal("status", "PUBLISHED"),
		]),
		feedCounts(c, c.publicDB, "follows", "followingId", ids),
	]);
	return kept.map((row) => ({
		...authorDTO(row),
		_count: {
			posts: posts.get(row.$id) ?? 0,
			followeds: followers.get(row.$id) ?? 0,
		},
	}));
}
export function readScouting(input: ScoutingRequest) {
	return boundary(async (): Promise<ScoutingPage> => {
		const { viewer } = await identity();
		const c = publicReadConnection();
		const reader = c.reader();
		const { ids, hasNext } = await scoutedPlayerIds(
			viewer,
			input,
			(tableId, queries) => feedList(c, reader, tableId, queries),
		);
		return { users: await scoutedUsers(c, ids), hasNext };
	});
}
