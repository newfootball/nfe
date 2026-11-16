import { isAccountActive } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { Query } from "node-appwrite";
import { CITY_PLACE_IDS, type DirectoryCity } from "./directory-catalog";
import type { DirectoryInput } from "./directory-input";
import { publicReadConnection } from "./feed.server";
import { authorDTO } from "./feed-contract";
// Profiles saved before the city search keep only free-text localisation; they still
// match on it until their owner picks a city, as the page did before cityId existed.
export function cityFilter(city: DirectoryCity) {
	return Query.or([
		Query.equal("cityId", CITY_PLACE_IDS[city]),
		Query.and([Query.isNull("cityId"), Query.contains("localisation", [city])]),
	]);
}
export async function readDirectory(input: DirectoryInput) {
	const c = publicReadConnection();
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
	const result = await c.publicDB.listRows({
		databaseId: c.databaseId,
		tableId: "profiles",
		queries,
		total: false,
	});
	const active = await Promise.all(
		result.rows.slice(0, 20).map((row) => isAccountActive(row.$id)),
	);
	return {
		users: result.rows
			.slice(0, 20)
			.filter((_row, index) => active[index])
			.map(authorDTO),
		hasNext: result.rows.length > 20,
	};
}
