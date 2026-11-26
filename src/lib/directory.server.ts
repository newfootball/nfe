import { isAccountActive } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { Query, type TablesDB } from "node-appwrite";
import {
	CITY_PLACE_IDS,
	DIRECTORY_CITIES,
	DIRECTORY_POSITIONS,
	DIRECTORY_TYPES,
	type DirectoryCity,
	directoryPath,
} from "./directory-catalog";
import type { DirectoryInput } from "./directory-input";
import { publicReadConnection } from "./feed.server";
import { authorDTO } from "./feed-contract";
import { excludeHidden, hiddenAccounts } from "./listing-visibility.server";
import { reportUnexpected } from "./server-failure.server";
// Profiles saved before the city search keep only free-text localisation; they still
// match on it until their owner picks a city, as the page did before cityId existed.
export function cityFilter(city: DirectoryCity) {
	return Query.or([
		Query.equal("cityId", CITY_PLACE_IDS[city]),
		Query.and([Query.isNull("cityId"), Query.contains("localisation", [city])]),
	]);
}
export type DirectoryServices = {
	db: Pick<TablesDB, "listRows">;
	databaseId: string;
	active: (userId: string) => Promise<boolean>;
	hidden?: string[];
};
export type DirectoryListing = {
	users: ReturnType<typeof authorDTO>[];
	hasNext: boolean;
	unavailable: boolean;
};
// A failed query (e.g. a schema not yet migrated) is logged and rendered as an
// unavailable listing, never a 500 and never a silently broader filter.
export async function readDirectoryWith(
	input: DirectoryInput,
	connect: () => DirectoryServices,
	report: (error: unknown) => void,
): Promise<DirectoryListing> {
	try {
		return { ...(await list(input, connect())), unavailable: false };
	} catch (error) {
		report(error);
		return { users: [], hasNext: false, unavailable: true };
	}
}
export function readDirectory(
	input: DirectoryInput,
	active: (userId: string) => Promise<boolean> = isAccountActive,
) {
	return readDirectoryWith(
		input,
		() => {
			const c = publicReadConnection();
			return {
				db: c.publicDB,
				databaseId: c.databaseId,
				active,
				hidden: hiddenAccounts(),
			};
		},
		(error) => reportUnexpected("directory", error),
	);
}
/** Every first directory page: types, then positions, then cities. */
export function directoryFirstPages(): DirectoryInput[] {
	return [
		...DIRECTORY_TYPES.map((type) => ({ type, page: 1 })),
		...DIRECTORY_POSITIONS.map((position) => ({
			type: "players" as const,
			position,
			page: 1,
		})),
		...DIRECTORY_CITIES.map((city) => ({
			type: "players" as const,
			city,
			page: 1,
		})),
	];
}
// Same listing as the page itself, so the sitemap keeps exactly the pages that are
// indexable. An unavailable listing counts as empty: better absent than thin.
export async function nonEmptyDirectoryPaths(
	read: (input: DirectoryInput) => Promise<DirectoryListing>,
) {
	const inputs = directoryFirstPages();
	const listings = await Promise.all(inputs.map(read));
	return new Set(
		inputs
			.filter((_input, index) => listings[index]?.users.length)
			.map(directoryPath),
	);
}
async function list(input: DirectoryInput, s: DirectoryServices) {
	const types = {
		players: "PLAYER",
		coaches: "COACH",
		recruiters: "RECRUITER",
		clubs: "CLUB",
	};
	const queries = [
		Query.equal("isOnboarded", true),
		Query.equal("userType", types[input.type]),
		Query.orderDesc("createdAt"),
		Query.orderDesc("$id"),
		Query.limit(21),
		Query.offset((input.page - 1) * 20),
		...excludeHidden("$id", s.hidden ?? []),
		Query.select([
			"$id",
			"name",
			"image",
			"localisation",
			"userType",
			"position",
			"isOnboarded",
			"createdAt",
		]),
	];
	if (input.position)
		queries.push(
			Query.contains("position", [
				input.position.replaceAll("-", "_").toUpperCase(),
			]),
		);
	if (input.city) queries.push(cityFilter(input.city));
	const result = await s.db.listRows({
		databaseId: s.databaseId,
		tableId: "profiles",
		queries,
		total: false,
	});
	const active = await Promise.all(
		result.rows.slice(0, 20).map((row) => s.active(row.$id)),
	);
	return {
		users: result.rows
			.slice(0, 20)
			.filter((_row, index) => active[index])
			.map(authorDTO),
		hasNext: result.rows.length > 20,
	};
}
