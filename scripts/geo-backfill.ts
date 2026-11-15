// Operator tool for city geolocation: applies the additive geo-v1 schema, then
// geocodes the free-text `profiles.localisation` once through Photon. It prints
// counts only, never a city or a profile id. Dry run unless `--apply` is given.
// Unresolved profiles keep their text; the profile form asks them to pick again.
import { resolve } from "node:path";
import { Client, Query, TablesDB } from "node-appwrite";
import { type Place, parsePhoton, photonUrl } from "../src/lib/geo-contract";

export type BackfillRow = {
	$id: string;
	localisation?: unknown;
	cityId?: unknown;
};
/** Distinct, normalized city texts of profiles that have no geolocated city yet. */
export function backfillPlan(rows: BackfillRow[]) {
	const groups = new Map<string, string[]>();
	for (const row of rows) {
		if (row.cityId) continue;
		const text =
			typeof row.localisation === "string" ? row.localisation.trim() : "";
		if (text.length < 2) continue;
		const key = text.normalize("NFC").toLocaleLowerCase("fr").slice(0, 80);
		groups.set(key, [...(groups.get(key) ?? []), row.$id]);
	}
	return groups;
}
export function geoColumns(place: Place) {
	return {
		cityId: place.id,
		cityCountry: place.country,
		cityLocation: [place.lon, place.lat],
	};
}
function env(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(`Missing ${name}`);
	return value;
}
function database(keyName: string) {
	return {
		db: new TablesDB(
			new Client()
				.setEndpoint(env("START_APPWRITE_ENDPOINT"))
				.setProject(env("START_APPWRITE_PROJECT"))
				.setKey(env(keyName)),
		),
		databaseId: env("START_APPWRITE_DATABASE"),
	};
}
async function provision() {
	const { db, databaseId } = database("NFE_GEO_SCHEMA_KEY");
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	await (await import(`${directory}/geo-v1.mts`)).provisionGeoV1(
		db,
		databaseId,
	);
	process.stdout.write("geo-v1 schema ready.\n");
}
async function candidates(db: TablesDB, databaseId: string) {
	const rows: BackfillRow[] = [];
	let cursor: string | undefined;
	for (;;) {
		const page = await db.listRows({
			databaseId,
			tableId: "profiles",
			queries: [
				Query.isNull("cityId"),
				Query.isNotNull("localisation"),
				Query.select(["$id", "localisation", "cityId"]),
				Query.orderAsc("$id"),
				Query.limit(100),
				...(cursor ? [Query.cursorAfter(cursor)] : []),
			],
			total: false,
		});
		rows.push(...(page.rows as unknown as BackfillRow[]));
		if (page.rows.length < 100) return rows;
		cursor = page.rows.at(-1)?.$id;
	}
}
async function geocode(text: string) {
	const base = process.env.START_PHOTON_URL ?? "https://photon.komoot.io";
	const response = await fetch(photonUrl(base, { q: text, locale: "fr" }, 1), {
		headers: { Accept: "application/json", "User-Agent": "NFE/1.0" },
		signal: AbortSignal.timeout(10_000),
	});
	if (!response.ok) throw new Error(`Photon answered ${response.status}`);
	return parsePhoton(await response.json(), 1)[0] ?? null;
}
async function backfill(apply: boolean) {
	const { db, databaseId } = database("NFE_GEO_BACKFILL_KEY");
	const plan = backfillPlan(await candidates(db, databaseId));
	const counts = { texts: plan.size, profiles: 0, resolved: 0, unresolved: 0 };
	for (const [text, ids] of plan) {
		counts.profiles += ids.length;
		const place = await geocode(text);
		await Bun.sleep(1100);
		if (!place) {
			counts.unresolved += ids.length;
			continue;
		}
		counts.resolved += ids.length;
		if (apply)
			for (const rowId of ids)
				await db.updateRow({
					databaseId,
					tableId: "profiles",
					rowId,
					data: geoColumns(place),
				});
	}
	process.stdout.write(`${JSON.stringify({ apply, ...counts })}\n`);
}
if (import.meta.main) {
	const [action, flag] = process.argv.slice(2);
	if (action === "provision") await provision();
	else if (action === "run") await backfill(flag === "--apply");
	else {
		process.stderr.write(
			"Usage: bun run geo:backfill provision | run [--apply]\n",
		);
		process.exit(2);
	}
}
