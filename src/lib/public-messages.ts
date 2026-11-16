import type { Locale } from "./messages";

export const footerMessages = {
	fr: {
		label: "Navigation secondaire",
		platform: "Plateforme",
		explore: "Explorer",
		publish: "Publier une vidéo",
		messages: "Messages",
		directories: "Annuaires",
		positions: "Par poste",
		cities: "Par ville",
		allPositions: "Tous les postes",
		legal: "Légal",
		resources: "Ressources",
		about: "À propos",
		language: "English",
		rights: "Tous droits réservés.",
	},
	en: {
		label: "Secondary navigation",
		platform: "Platform",
		explore: "Explore",
		publish: "Post a video",
		messages: "Messages",
		directories: "Directories",
		positions: "By position",
		cities: "By city",
		allPositions: "All positions",
		legal: "Legal",
		resources: "Resources",
		about: "About",
		language: "Français",
		rights: "All rights reserved.",
	},
} as const satisfies Record<Locale, Record<string, string>>;

export const publicBarMessages = {
	fr: {
		nav: "Navigation publique",
		explore: "Explorer",
		players: "Joueurs",
		clubs: "Clubs",
		about: "À propos",
	},
	en: {
		nav: "Public navigation",
		explore: "Explore",
		players: "Players",
		clubs: "Clubs",
		about: "About",
	},
} as const;

export const siteMapMessages = {
	fr: {
		title: "Plan du site",
		description:
			"Toutes les pages publiques de NFE : accueil, annuaires de joueurs, entraîneurs, recruteurs et clubs, informations légales et glossaire du football.",
		main: "Pages principales",
		home: "Accueil",
		explore: "Explorer les vidéos",
		about: "À propos",
		directories: "Annuaires",
		positions: "Joueurs par poste",
		cities: "Joueurs par ville",
		legal: "Informations légales et aide",
		language: "English version",
	},
	en: {
		title: "Site map",
		description:
			"Every public NFE page: home, player, coach, recruiter and club directories, legal information and football glossary.",
		main: "Main pages",
		home: "Home",
		explore: "Explore videos",
		about: "About us",
		directories: "Directories",
		positions: "Players by position",
		cities: "Players by city",
		legal: "Legal information and help",
		language: "Version française",
	},
} as const satisfies Record<Locale, Record<string, string>>;

export const glossaryMessages = {
	fr: {
		profiles: "Voir les profils",
		related: "Termes associés",
		back: "Retour au glossaire",
	},
	en: {
		profiles: "See profiles",
		related: "Related terms",
		back: "Back to the glossary",
	},
} as const;
