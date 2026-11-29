export const messages = {
	fr: {
		home: "Accueil",
		about: "À propos",
		title: "Le football commence ici",
		intro: "Un nouvel espace pour les joueurs, entraîneurs et clubs.",
		theme: "Changer le thème",
		missing: "Page introuvable",
		missingText: "Cette page n'existe pas ou n'est plus disponible.",
		error: "Une erreur est survenue",
		errorText: "Le contenu n'a pas pu être chargé. Réessaie dans un instant.",
		retry: "Réessayer",
		showPassword: "Afficher le mot de passe",
		hidePassword: "Masquer le mot de passe",
		backHome: "Retour à l'accueil",
		loading: "Chargement…",
		mainNavigation: "Navigation principale",
		pagination: "Pagination",
		profile: "Profil",
		otherLanguage: "English",
		colon: " : ",
		percent: " %",
	},
	en: {
		home: "Home",
		about: "About",
		title: "Football starts here",
		intro: "A new space for players, coaches and clubs.",
		theme: "Change theme",
		missing: "Page not found",
		missingText: "This page does not exist or is no longer available.",
		error: "Something went wrong",
		errorText: "The content could not be loaded. Try again in a moment.",
		retry: "Try again",
		showPassword: "Show password",
		hidePassword: "Hide password",
		backHome: "Back to home",
		loading: "Loading…",
		mainNavigation: "Main navigation",
		pagination: "Pagination",
		profile: "Profile",
		otherLanguage: "Français",
		colon: ": ",
		percent: "%",
	},
};
export type Locale = keyof typeof messages;

export const intlLocales = {
	fr: "fr-FR",
	en: "en-GB",
} as const satisfies Record<Locale, string>;

export function otherLocale(locale: Locale): Locale {
	return locale === "fr" ? "en" : "fr";
}

export function toLocale(value: string): Locale {
	return value === "en" ? "en" : "fr";
}
