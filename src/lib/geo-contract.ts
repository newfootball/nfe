import { z } from "zod/mini";

export const PlaceIdSchema = z.string().check(z.regex(/^[NWR][1-9]\d{0,18}$/));
export const PlaceSchema = z.strictObject({
	id: PlaceIdSchema,
	label: z.string().check(z.trim(), z.minLength(2), z.maxLength(255)),
	lon: z.number().check(z.gte(-180), z.lte(180)),
	lat: z.number().check(z.gte(-90), z.lte(90)),
	country: z.nullable(z.string().check(z.regex(/^[A-Z]{2}$/))),
});
export type Place = z.infer<typeof PlaceSchema>;
export const CitySearchSchema = z.strictObject({
	q: z.string().check(z.trim(), z.minLength(2), z.maxLength(80)),
	locale: z.enum(["fr", "en"]),
});
export type CitySearch = z.infer<typeof CitySearchSchema>;
export const SCOUTING_RADII = [10, 25, 50, 100, 200] as const;

const FeatureSchema = z.object({
	geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
	properties: z.object({
		osm_type: z.string(),
		osm_id: z.number(),
		name: z.optional(z.string()),
		county: z.optional(z.string()),
		state: z.optional(z.string()),
		country: z.optional(z.string()),
		countrycode: z.optional(z.string()),
	}),
});
const PhotonSchema = z.object({ features: z.array(z.unknown()) });

export const PREFERRED_COUNTRY = "FR";

// Stable: the preferred country first, then the rest in upstream relevance order.
export function rankPlaces(places: Place[], country: string) {
	return places
		.map((place, index) => ({ place, index }))
		.sort(
			(a, b) =>
				Number(b.place.country === country) -
					Number(a.place.country === country) || a.index - b.index,
		)
		.map(({ place }) => place);
}

// Photon (OpenStreetMap) GeoJSON → validated places; malformed features are dropped.
export function parsePhoton(
	value: unknown,
	limit = 6,
	country: string | null = null,
): Place[] {
	const parsed = PhotonSchema.safeParse(value);
	if (!parsed.success) return [];
	const places: Place[] = [];
	const seen = new Set<string>();
	for (const raw of parsed.data.features) {
		const feature = FeatureSchema.safeParse(raw);
		if (!feature.success) continue;
		const p = feature.data.properties;
		const [lon, lat] = feature.data.geometry.coordinates;
		const parts = [p.name, p.state ?? p.county, p.country].filter(
			(v, i, all): v is string => !!v && all.indexOf(v) === i,
		);
		const place = PlaceSchema.safeParse({
			id: `${p.osm_type}${p.osm_id}`,
			label: parts.join(", ").slice(0, 255),
			lon,
			lat,
			country: p.countrycode?.toUpperCase() ?? null,
		});
		if (!place.success || !p.name) continue;
		const key = place.data.label.toLocaleLowerCase("fr");
		if (seen.has(place.data.id) || seen.has(key)) continue;
		seen.add(place.data.id);
		seen.add(key);
		places.push(place.data);
	}
	return (country ? rankPlaces(places, country) : places).slice(0, limit);
}
export function photonUrl(base: string, input: CitySearch, limit = 15) {
	const url = new URL("/api/", base);
	url.searchParams.set("q", input.q);
	url.searchParams.set("lang", input.locale);
	url.searchParams.set("limit", String(limit));
	for (const tag of ["place:city", "place:town", "place:village"])
		url.searchParams.append("osm_tag", tag);
	return url;
}
