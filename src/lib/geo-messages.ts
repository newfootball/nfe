export const geoMessages = {
	fr: {
		placeholder: "Rechercher une ville",
		loading: "Recherche…",
		empty: "Aucune ville trouvée.",
		error: "Recherche de villes indisponible.",
		pick: "Choisissez une ville dans la liste.",
		legacy:
			"Ville non localisée : choisissez-la dans la liste pour apparaître dans les recherches.",
		clear: "Effacer la ville",
		anyCity: "Toutes les villes",
		city: "Ville",
		radius: "Rayon",
		km: (n: number) => `${n} km`,
	},
	en: {
		placeholder: "Search a city",
		loading: "Searching…",
		empty: "No city found.",
		error: "City search unavailable.",
		pick: "Pick a city from the list.",
		legacy: "City not located: pick it from the list to appear in searches.",
		clear: "Clear city",
		anyCity: "All cities",
		city: "City",
		radius: "Radius",
		km: (n: number) => `${n} km`,
	},
} as const;
