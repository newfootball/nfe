// Zod-free so the footer and site map do not ship the schema runtime.
export const DIRECTORY_TYPES = [
	"players",
	"coaches",
	"recruiters",
	"clubs",
] as const;
export const DIRECTORY_POSITIONS = [
	"goalkeeper",
	"centre-back",
	"right-back",
	"left-back",
	"defensive-midfielder",
	"centre-midfielder",
	"attacking-midfielder",
	"right-winger",
	"left-winger",
	"centre-forward",
	"striker",
] as const;
export const DIRECTORY_CITIES = [
	"paris",
	"marseille",
	"lyon",
	"toulouse",
	"nice",
	"nantes",
	"strasbourg",
	"montpellier",
	"bordeaux",
	"lille",
] as const;
export type DirectoryCity = (typeof DIRECTORY_CITIES)[number];
const CITY_LABELS: Record<DirectoryCity, string> = {
	paris: "Paris",
	marseille: "Marseille",
	lyon: "Lyon",
	toulouse: "Toulouse",
	nice: "Nice",
	nantes: "Nantes",
	strasbourg: "Strasbourg",
	montpellier: "Montpellier",
	bordeaux: "Bordeaux",
	lille: "Lille",
};
// OpenStreetMap ids as returned by the city search (Photon), stored in profiles.cityId.
export const CITY_PLACE_IDS: Record<DirectoryCity, string> = {
	paris: "R71525",
	marseille: "R76469",
	lyon: "R120965",
	toulouse: "R35738",
	nice: "R170100",
	nantes: "R59874",
	strasbourg: "R71033",
	montpellier: "R28722",
	bordeaux: "R105270",
	lille: "R58404",
};
/** Display name of a directory city; slugs are not names (accents, hyphens). */
export function cityLabel(city: DirectoryCity) {
	return CITY_LABELS[city];
}
export function directoryPath(input: Omit<DirectoryEntry, "page">) {
	if (input.position) return `/players/${input.position}`;
	if (input.city) return `/players/city/${input.city}`;
	return `/${input.type}`;
}
export const directoryLabels = {
	fr: {
		players: "Joueurs",
		coaches: "Entraîneurs",
		recruiters: "Recruteurs",
		clubs: "Clubs",
		empty: "Aucun profil trouvé.",
		unavailable:
			"L’annuaire est momentanément indisponible. Réessayez dans quelques minutes.",
		next: "Page suivante",
		previous: "Page précédente",
	},
	en: {
		players: "Players",
		coaches: "Coaches",
		recruiters: "Recruiters",
		clubs: "Clubs",
		empty: "No profiles found.",
		unavailable:
			"The directory is temporarily unavailable. Please try again in a few minutes.",
		next: "Next page",
		previous: "Previous page",
	},
};

const positionTitles = {
	fr: [
		"Gardiens de but",
		"Défenseurs centraux",
		"Arrières droits",
		"Arrières gauches",
		"Milieux défensifs",
		"Milieux centraux",
		"Milieux offensifs",
		"Ailiers droits",
		"Ailiers gauches",
		"Avants-centres",
		"Attaquants",
	],
	en: [
		"Goalkeepers",
		"Centre-backs",
		"Right-backs",
		"Left-backs",
		"Defensive midfielders",
		"Central midfielders",
		"Attacking midfielders",
		"Right wingers",
		"Left wingers",
		"Centre-forwards",
		"Strikers",
	],
};
export type DirectoryEntry = {
	type: (typeof DIRECTORY_TYPES)[number];
	position?: (typeof DIRECTORY_POSITIONS)[number];
	city?: DirectoryCity;
	page?: number;
};
export function directoryTitle(locale: "fr" | "en", input: DirectoryEntry) {
	if (input.position)
		return (
			positionTitles[locale][DIRECTORY_POSITIONS.indexOf(input.position)] ??
			directoryLabels[locale].players
		);
	const title = directoryLabels[locale][input.type];
	return input.city
		? `${title} ${locale === "fr" ? "à" : "in"} ${cityLabel(input.city)}`
		: title;
}
