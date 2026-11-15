import type { Column, Index } from "./schema.mts";

export const geoV1Version = "geo-v1";
export type GeoColumn = Column | { type: "point"; required: false };
// Optional columns on profiles; rows without a resolved city keep null values.
export const geoV1Columns: Record<
	string,
	{ columns: Record<string, GeoColumn>; indexes: Index[] }
> = {
	profiles: {
		columns: {
			cityId: { type: "string", size: 64, required: false },
			cityCountry: { type: "string", size: 2, required: false },
			cityLocation: { type: "point", required: false },
		},
		indexes: [{ key: "geo_city", columns: ["cityId"], type: "key" }],
	},
};
export const geoV1Digest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify(geoV1Columns))
	.digest("hex");
