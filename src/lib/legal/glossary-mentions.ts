import { glossary } from "./glossary";

type Language = keyof typeof glossary;

/** What counts as a term in an article, by term id: the term itself by default, [] for never. */
export const glossaryWordings: Record<
	Language,
	Record<string, readonly string[]>
> = {
	fr: {
		gardien: ["gardien de but", "gardien"],
		lateral: ["latéral", "latéraux", "arrière droit", "arrière gauche"],
		"milieu-defensif": ["milieu défensif", "sentinelle"],
		"milieu-central": ["milieu central", "milieu relayeur"],
		meneur: ["milieu offensif", "meneur de jeu", "numéro 10"],
		"avant-centre": ["avant-centre", "numéro 9"],
		"categories-u": [
			"catégorie U",
			"U7",
			"U8",
			"U9",
			"U10",
			"U11",
			"U12",
			"U13",
			"U14",
			"U15",
			"U16",
			"U17",
			"U18",
			"U19",
			"U20",
		],
		"seniors-veterans": ["vétéran"],
		"district-ligue": ["district", "ligue régionale"],
		national: ["National 2", "National 3"],
		"foot-a-8": ["football à 8", "foot à 8", "football à 11", "foot à 11"],
		licence: ["licence FFF", "licence"],
		recruteur: ["recruteur", "scout"],
		highlights: ["vidéo de temps forts", "temps forts", "highlights"],
		maillot: [],
		vestiaire: [],
		fil: [],
	},
	en: {
		"full-back": ["full-back", "right-back", "left-back"],
		"defensive-midfielder": ["defensive midfielder", "holding midfielder"],
		"centre-midfielder": [
			"centre midfielder",
			"central midfielder",
			"box-to-box",
		],
		playmaker: ["attacking midfielder", "playmaker", "number 10"],
		"centre-forward": ["centre-forward", "number 9"],
		"u-categories": [
			"U category",
			"U categories",
			"U7",
			"U8",
			"U9",
			"U10",
			"U11",
			"U12",
			"U13",
			"U14",
			"U15",
			"U16",
			"U17",
			"U18",
			"U19",
			"U20",
		],
		"seniors-veterans": ["veteran"],
		"district-league": ["district league", "regional league"],
		national: ["National 2", "National 3"],
		"small-sided": ["small-sided", "11-a-side"],
		licence: ["player licence", "FFF licence"],
		transfer: ["club transfer"],
		"talent-day": ["talent day"],
		agent: ["football agent", "agent"],
		highlights: ["highlights video", "highlights"],
		jersey: [],
		locker: [],
		feed: [],
	},
};

function mentionPattern(wording: string) {
	// Accents and case are normalized; each word may take a plural mark.
	const words = normalizeWording(wording)
		.split(/[\s-]+/)
		.map((word) => `${word.replace(/[^a-z0-9']/g, "")}[sx]?`);
	return `(?<![a-z0-9])${words.join("[\\s-]+")}(?![a-z0-9])`;
}

function normalizeWording(value: string) {
	return value
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/’/g, "'")
		.toLowerCase();
}

/** Ids of the terms a text uses, in glossary order. */
export function glossaryMentions(locale: Language, text: string) {
	const haystack = normalizeWording(text);
	return glossary[locale].groups
		.flatMap((group) => group.entries)
		.filter((entry) =>
			(glossaryWordings[locale][entry.id] ?? [entry.term]).some((wording) =>
				new RegExp(mentionPattern(wording)).test(haystack),
			),
		)
		.map((entry) => entry.id);
}
