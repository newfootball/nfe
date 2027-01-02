export const cityMapUrl = (city: string) =>
	`https://www.openstreetmap.org/search?query=${encodeURIComponent(city)}`;
