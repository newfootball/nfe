import { z } from "zod";

export const PlaceIdSchema = z.string().regex(/^[NWR][1-9]\d{0,18}$/);
export const PlaceSchema = z.strictObject({
	id: PlaceIdSchema,
	label: z.string().trim().min(2).max(255),
	lon: z.number().finite().min(-180).max(180),
	lat: z.number().finite().min(-90).max(90),
	country: z
		.string()
		.regex(/^[A-Z]{2}$/)
		.nullable(),
});
export type Place = z.infer<typeof PlaceSchema>;
export const CitySearchSchema = z.strictObject({
	q: z.string().trim().min(2).max(80),
	locale: z.enum(["fr", "en"]),
});
export type CitySearch = z.infer<typeof CitySearchSchema>;
export const SCOUTING_RADII = [10, 25, 50, 100, 200] as const;

const FeatureSchema = z.object({
	geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
	properties: z.object({
		osm_type: z.string(),
		osm_id: z.number(),
		name: z.string().optional(),
		county: z.string().optional(),
		state: z.string().optional(),
		country: z.string().optional(),
		countrycode: z.string().optional(),
	}),
});
const PhotonSchema = z.object({ features: z.array(z.unknown()) });

// Photon (OpenStreetMap) GeoJSON → validated places; malformed features are dropped.
export function parsePhoton(value: unknown, limit = 6): Place[] {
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
		if (places.length === limit) break;
	}
	return places;
}
export function photonUrl(base: string, input: CitySearch, limit = 8) {
	const url = new URL("/api/", base);
	url.searchParams.set("q", input.q);
	url.searchParams.set("lang", input.locale);
	url.searchParams.set("limit", String(limit));
	for (const tag of ["place:city", "place:town", "place:village"])
		url.searchParams.append("osm_tag", tag);
	return url;
}
