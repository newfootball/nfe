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
	hasPhysicalFilter,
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
async function scoutStatus(id: string, read: ScoutingReader, admin: boolean) {
	const [[own], [details]] = await Promise.all([
		read("profiles", [
			Query.equal("$id", id),
			Query.select(["$id", "userType"]),
			Query.limit(1),
		]),
		admin
			? Promise.resolve([])
			: read("private_profiles", [
					Query.equal("$id", id),
					Query.select(["$id", "scoutVerification"]),
					Query.limit(1),
				]),
	]);
	return scoutAccess(own?.userType, details?.scoutVerification, admin);
}
export async function scoutVerified(id: string, read: ScoutingReader) {
	return (await scoutStatus(id, read, false)) === "allowed";
}
export async function requireScout(viewer: Viewer, read: ScoutingReader) {
	const admin = viewer.role === "admin";
	if ((await scoutStatus(viewer.id, read, admin)) !== "allowed")
		throw new AuthFailure("forbidden");
}
type Filters = Omit<ScoutingRequest, "page" | "city" | "lon" | "lat">;
function filterQueries(input: Filters) {
	const queries: string[] = [];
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
	for (const [column, min, max] of [
		["size", input.minSize, input.maxSize],
		["weight", input.minWeight, input.maxWeight],
	] as const) {
		if (min !== undefined) queries.push(Query.greaterThanEqual(column, min));
		if (max !== undefined) queries.push(Query.lessThanEqual(column, max));
	}
	if (input.gender) queries.push(Query.equal("gender", input.gender));
	if (input.contract) queries.push(Query.equal("contract", input.contract));
	if (input.licensed !== undefined)
		queries.push(Query.equal("licensed", input.licensed));
	return queries;
}
/** Listed players of profile_locations matching a search around a city. */
export function nearbyPlayerQueries(
	input: Filters & { lon: number; lat: number },
) {
	return [
		Query.equal("userType", "PLAYER"),
		Query.distanceLessThan(
			"cityLocation",
			[input.lon, input.lat],
			input.radius * 1000,
			true,
		),
		...excludeHidden("$id"),
		...(input.open ? [Query.equal("isOpen", true)] : []),
		...filterQueries(input),
	];
}
export async function scoutedPlayerIds(
	viewer: Viewer,
	input: ScoutingRequest,
	read: ScoutingReader,
) {
	await requireScout(viewer, read);
	const { city, lon, lat } = input;
	const near = city !== undefined && lon !== undefined && lat !== undefined;
	// Private details are only copied there by players who opted in.
	const physical = hasPhysicalFilter(input);
	// Without a city, public profile rows list the most recent open players.
	const matches = near
		? nearbyPlayerQueries({ ...input, lon, lat })
		: [
				Query.equal("userType", "PLAYER"),
				...(physical ? [] : [Query.equal("isOnboarded", true)]),
				Query.equal("isOpen", true),
				...excludeHidden("$id"),
				...filterQueries(input),
			];
	const located = await read(
		near || physical ? "profile_locations" : "profiles",
		[
			...matches,
			Query.notEqual("$id", viewer.id),
			Query.orderDesc("createdAt"),
			Query.orderDesc("$id"),
			Query.limit(SCOUTING_PAGE_SIZE + 1),
			Query.offset((input.page - 1) * SCOUTING_PAGE_SIZE),
			Query.select(["$id"]),
		],
	);
	return {
		ids: located.slice(0, SCOUTING_PAGE_SIZE).map((r) => r.$id),
		hasNext: located.length > SCOUTING_PAGE_SIZE,
	};
}
// Public player rows in the given order, active accounts only, with their counts.
export async function scoutedUsers(
	c: ReturnType<typeof publicReadConnection>,
	pageIds: string[],
): Promise<ExploreUser[]> {
	const rows = pageIds.length
		? await feedList(c, c.publicDB, "profiles", [
				Query.equal("$id", pageIds),
				Query.equal("isOnboarded", true),
				Query.equal("userType", "PLAYER"),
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
