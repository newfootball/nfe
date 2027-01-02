import type { Locale } from "./messages";

export const blogMessages = {
	fr: {
		title: "Blog du football amateur",
		description:
			"Conseils, détections, recrutement et vie des clubs : les articles NFE pour progresser et te faire repérer.",
		intro:
			"Détections, recrutement, progression : des articles pour avancer dans le football amateur.",
		empty: "Aucun article pour le moment. Reviens bientôt !",
		updated: "Mis à jour le",
		minutes: "min de lecture",
		toc: "Sommaire",
		pagination: "Pages du blog",
		newer: "Articles plus récents",
		older: "Articles plus anciens",
		glossary: "Les mots du glossaire",
		glossaryLead: "Un terme t'échappe ? Consulte le",
		back: "Retour au blog",
		related: "À lire sur le blog",
		explore: "Lire le blog",
	},
	en: {
		title: "Grassroots football blog",
		description:
			"Trials, recruitment, training and club life: NFE articles to help you improve and get noticed.",
		intro:
			"Trials, recruitment, improvement: articles to help you move forward in grassroots football.",
		empty: "No article yet. Come back soon!",
		updated: "Updated on",
		minutes: "min read",
		toc: "Contents",
		pagination: "Blog pages",
		newer: "Newer articles",
		older: "Older articles",
		glossary: "Glossary terms",
		glossaryLead: "Not sure about a term? See the",
		back: "Back to the blog",
		related: "On the blog",
		explore: "Read the blog",
	},
} as const satisfies Record<Locale, Record<string, string>>;
