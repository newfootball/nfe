import "@tanstack/react-start/server-only";
import {
	type CitySearch,
	type Place,
	PREFERRED_COUNTRY,
	parsePhoton,
	photonUrl,
} from "./geo-contract";
import { reportUnexpected } from "./server-failure.server";

const cache = new Map<string, { at: number; places: Place[] }>();
const TTL = 24 * 3600_000,
	MAX_ENTRIES = 1000,
	WINDOW = 10_000,
	MAX_UPSTREAM = 20;
let calls: number[] = [];

function photonBase() {
	const value = process.env.START_PHOTON_URL || "https://photon.komoot.io";
	const url = new URL(value);
	if (url.protocol !== "https:" && url.hostname !== "127.0.0.1")
		throw new Error("Photon endpoint must use https");
	return url.origin;
}
type CityResult =
	| { ok: true; value: Place[] }
	| { ok: false; error: "unavailable" };
// Public proxy: the browser never calls OSM directly. Bounded by cache and a global budget.
export async function searchCities(input: CitySearch): Promise<CityResult> {
	const key = `${input.locale}:${input.q.normalize("NFC").toLocaleLowerCase("fr")}`;
	const hit = cache.get(key);
	if (hit && Date.now() - hit.at < TTL) return { ok: true, value: hit.places };
	const now = Date.now();
	calls = calls.filter((t) => now - t < WINDOW);
	if (calls.length >= MAX_UPSTREAM) return { ok: false, error: "unavailable" };
	calls.push(now);
	try {
		const response = await fetch(photonUrl(photonBase(), input), {
			headers: { Accept: "application/json", "User-Agent": "NFE/1.0" },
			signal: AbortSignal.timeout(4000),
		});
		if (!response.ok) return { ok: false, error: "unavailable" };
		const places = parsePhoton(await response.json(), 6, PREFERRED_COUNTRY);
		const oldest = cache.keys().next().value;
		if (cache.size >= MAX_ENTRIES && oldest !== undefined) cache.delete(oldest);
		cache.set(key, { at: now, places });
		return { ok: true, value: places };
	} catch (e) {
		reportUnexpected("geo", e);
		return { ok: false, error: "unavailable" };
	}
}
