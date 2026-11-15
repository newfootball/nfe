import type { Localized } from "./types";

export type GlossaryEntry = {
	id: string;
	term: string;
	definition: string;
	href?: string;
};

export type Glossary = {
	title: string;
	description: string;
	intro: string;
	groups: readonly { title: string; entries: readonly GlossaryEntry[] }[];
};

export const glossary: Localized<Glossary> = {
	fr: {
		title: "Glossaire du football amateur",
		description:
			"Postes, catégories, compétitions, recrutement et vidéo : le glossaire NFE explique simplement les termes du football amateur.",
		intro:
			"Joueur, parent, entraîneur ou recruteur : retrouvez les définitions des mots les plus utilisés dans le football amateur et sur NFE.",
		groups: [
			{
				title: "Postes",
				entries: [
					{
						id: "gardien",
						term: "Gardien de but",
						definition:
							"Dernier rempart de l'équipe, seul joueur autorisé à utiliser les mains dans sa surface de réparation. Il organise aussi la défense et relance le jeu.",
						href: "/players/goalkeeper",
					},
					{
						id: "defenseur-central",
						term: "Défenseur central",
						definition:
							"Joueur placé au cœur de la défense, chargé du marquage des attaquants, du jeu de tête et de la première relance.",
						href: "/players/centre-back",
					},
					{
						id: "lateral",
						term: "Latéral (arrière droit / gauche)",
						definition:
							"Défenseur positionné sur un côté, qui défend face aux ailiers et participe aux attaques par des montées et des centres.",
						href: "/players/right-back",
					},
					{
						id: "milieu-defensif",
						term: "Milieu défensif (sentinelle)",
						definition:
							"Milieu placé devant la défense pour récupérer le ballon, couper les lignes de passe et orienter le jeu.",
						href: "/players/defensive-midfielder",
					},
					{
						id: "milieu-central",
						term: "Milieu central (relayeur)",
						definition:
							"Joueur polyvalent qui fait le lien entre défense et attaque, par sa capacité à courir, récupérer et distribuer.",
						href: "/players/centre-midfielder",
					},
					{
						id: "meneur",
						term: "Milieu offensif (meneur de jeu, « numéro 10 »)",
						definition:
							"Créateur placé derrière les attaquants, chargé de la dernière passe et de l'animation offensive.",
						href: "/players/attacking-midfielder",
					},
					{
						id: "ailier",
						term: "Ailier",
						definition:
							"Attaquant excentré, rapide et percutant, qui élimine en un contre un, centre ou repique vers le but.",
						href: "/players/right-winger",
					},
					{
						id: "avant-centre",
						term: "Avant-centre (numéro 9)",
						definition:
							"Attaquant de pointe, référence offensive de l'équipe, chargé de conclure les actions et de fixer les défenseurs.",
						href: "/players/centre-forward",
					},
				],
			},
			{
				title: "Catégories et compétitions",
				entries: [
					{
						id: "categories-u",
						term: "Catégories U (U7 à U20)",
						definition:
							"Les catégories jeunes sont désignées par « U » (under) suivi de l'âge maximal atteint dans la saison : un joueur U15 a moins de 15 ans au 31 décembre de l'année de fin de saison.",
					},
					{
						id: "seniors-veterans",
						term: "Seniors et vétérans",
						definition:
							"Les seniors regroupent les joueurs adultes ; les vétérans (ou « anciens ») désignent les catégories de plus de 35 ans environ.",
					},
					{
						id: "district-ligue",
						term: "District et Ligue",
						definition:
							"Instances régionales de la Fédération française de football. Les districts organisent les championnats départementaux, les ligues les championnats régionaux (R1, R2, R3).",
					},
					{
						id: "national",
						term: "National 2 et National 3",
						definition:
							"Championnats nationaux amateurs les plus élevés en France, situés sous le National, antichambre du football professionnel.",
					},
					{
						id: "coupe-de-france",
						term: "Coupe de France",
						definition:
							"Compétition à élimination directe ouverte à tous les clubs affiliés, où les petits clubs amateurs peuvent affronter les professionnels.",
					},
					{
						id: "foot-a-8",
						term: "Football à 8 et à 11",
						definition:
							"Les jeunes catégories jouent sur des terrains réduits à effectif réduit (foot à 5 ou à 8) avant de passer au football à 11.",
					},
				],
			},
			{
				title: "Licence et recrutement",
				entries: [
					{
						id: "licence",
						term: "Licence FFF",
						definition:
							"Document délivré par la Fédération française de football via un club, obligatoire pour participer aux compétitions officielles. Elle comprend une assurance.",
					},
					{
						id: "mutation",
						term: "Mutation",
						definition:
							"Changement de club d'un joueur licencié. En dehors des périodes prévues, une mutation peut limiter le nombre de matchs joués avec le nouveau club.",
					},
					{
						id: "detection",
						term: "Détection",
						definition:
							"Séance ou journée organisée par un club, un district ou un centre de formation pour repérer de jeunes talents.",
					},
					{
						id: "essai",
						term: "Essai",
						definition:
							"Période où un joueur s'entraîne avec un club qui envisage de le recruter. Un essai sérieux n'exige jamais de paiement.",
					},
					{
						id: "recruteur",
						term: "Recruteur (scout)",
						definition:
							"Personne chargée d'observer des joueurs pour le compte d'un club ou d'une structure et de proposer des profils.",
						href: "/recruiters",
					},
					{
						id: "centre-de-formation",
						term: "Centre de formation",
						definition:
							"Structure d'un club professionnel qui forme des jeunes joueurs en combinant entraînement et scolarité.",
					},
					{
						id: "agent",
						term: "Agent sportif",
						definition:
							"Intermédiaire titulaire d'une licence délivrée par la fédération, seul habilité à être rémunéré pour mettre en relation un joueur et un club en vue d'un contrat.",
					},
				],
			},
			{
				title: "Vidéo et NFE",
				entries: [
					{
						id: "highlights",
						term: "Vidéo de temps forts (highlights)",
						definition:
							"Montage court de vos meilleures actions : buts, passes décisives, arrêts, dribbles. C'est le format le plus regardé par les recruteurs.",
					},
					{
						id: "match-complet",
						term: "Match complet",
						definition:
							"Vidéo intégrale d'une rencontre, utile pour juger le placement, les efforts sans ballon et la régularité d'un joueur.",
					},
					{
						id: "profil",
						term: "Profil NFE",
						definition:
							"Page publique qui présente un joueur, un entraîneur, un recruteur ou un club : poste, club, ville, biographie et vidéos.",
						href: "/players",
					},
					{
						id: "maillot",
						term: "Maillot",
						definition:
							"Avatar NFE affichant votre numéro et votre nom, qui vous identifie dans le fil et les commentaires.",
					},
					{
						id: "vestiaire",
						term: "Vestiaire",
						definition:
							"Rangée des publications récentes des membres que vous suivez, en haut de la page d'accueil.",
					},
					{
						id: "fil",
						term: "Fil d'actualité",
						definition:
							"Flux des vidéos et photos publiées par la communauté, classées pour vous faire découvrir de nouveaux talents.",
					},
				],
			},
		],
	},
	en: {
		title: "Grassroots football glossary",
		description:
			"Positions, age groups, competitions, scouting and video: the NFE glossary explains grassroots football terms in plain words.",
		intro:
			"Player, parent, coach or scout: find definitions of the words most used in grassroots football and on NFE.",
		groups: [
			{
				title: "Positions",
				entries: [
					{
						id: "goalkeeper",
						term: "Goalkeeper",
						definition:
							"The team's last line of defence and the only player allowed to use their hands inside their penalty area. Also organises the defence and restarts play.",
						href: "/players/goalkeeper",
					},
					{
						id: "centre-back",
						term: "Centre-back",
						definition:
							"Defender in the middle of the back line, in charge of marking strikers, winning headers and playing the first pass.",
						href: "/players/centre-back",
					},
					{
						id: "full-back",
						term: "Full-back (right / left back)",
						definition:
							"Wide defender who faces wingers and joins attacks with overlapping runs and crosses.",
						href: "/players/right-back",
					},
					{
						id: "defensive-midfielder",
						term: "Defensive midfielder (holding midfielder)",
						definition:
							"Midfielder in front of the defence who wins the ball back, cuts passing lanes and dictates the tempo.",
						href: "/players/defensive-midfielder",
					},
					{
						id: "centre-midfielder",
						term: "Centre midfielder (box-to-box)",
						definition:
							"Versatile player linking defence and attack through running, ball-winning and distribution.",
						href: "/players/centre-midfielder",
					},
					{
						id: "playmaker",
						term: 'Attacking midfielder (playmaker, "number 10")',
						definition:
							"Creative player behind the strikers, responsible for the final pass and attacking flow.",
						href: "/players/attacking-midfielder",
					},
					{
						id: "winger",
						term: "Winger",
						definition:
							"Fast, direct wide attacker who beats defenders one-on-one, crosses or cuts inside to shoot.",
						href: "/players/right-winger",
					},
					{
						id: "centre-forward",
						term: "Centre-forward (number 9)",
						definition:
							"The team's focal point in attack, finishing chances and occupying defenders.",
						href: "/players/centre-forward",
					},
				],
			},
			{
				title: "Age groups and competitions",
				entries: [
					{
						id: "u-categories",
						term: "U categories (U7 to U20)",
						definition:
							'Youth age groups are named "U" (under) followed by the maximum age reached in the season: a U15 player is under 15 on 31 December of the year the season ends.',
					},
					{
						id: "seniors-veterans",
						term: "Seniors and veterans",
						definition:
							"Seniors are adult players; veterans are the over-35 categories, roughly.",
					},
					{
						id: "district-league",
						term: "District and regional league",
						definition:
							"Regional bodies of the French Football Federation. Districts run county-level leagues, regional leagues run the R1, R2 and R3 divisions.",
					},
					{
						id: "national",
						term: "National 2 and National 3",
						definition:
							"The highest amateur national divisions in France, below National, the gateway to professional football.",
					},
					{
						id: "coupe-de-france",
						term: "Coupe de France",
						definition:
							"Knockout cup open to every affiliated club, where small amateur sides can face professional teams.",
					},
					{
						id: "small-sided",
						term: "Small-sided and 11-a-side football",
						definition:
							"Younger age groups play on smaller pitches with fewer players (5 or 8-a-side) before moving to 11-a-side.",
					},
				],
			},
			{
				title: "Registration and scouting",
				entries: [
					{
						id: "licence",
						term: "Player licence (FFF)",
						definition:
							"Registration issued by the French Football Federation through a club, required to play official competitions. It includes insurance.",
					},
					{
						id: "transfer",
						term: "Club transfer (mutation)",
						definition:
							"A registered player's move to another club. Outside the official windows, it may limit the number of games played for the new club.",
					},
					{
						id: "talent-day",
						term: "Talent day (détection)",
						definition:
							"Session organised by a club, district or academy to spot young talent.",
					},
					{
						id: "trial",
						term: "Trial",
						definition:
							"Period when a player trains with a club considering signing them. A genuine trial never requires payment.",
					},
					{
						id: "scout",
						term: "Scout",
						definition:
							"Person who watches players on behalf of a club or organisation and recommends profiles.",
						href: "/recruiters",
					},
					{
						id: "academy",
						term: "Academy",
						definition:
							"Professional club structure training young players while they continue their schooling.",
					},
					{
						id: "agent",
						term: "Football agent",
						definition:
							"Licensed intermediary, the only person allowed to be paid for connecting a player and a club with a view to a contract.",
					},
				],
			},
			{
				title: "Video and NFE",
				entries: [
					{
						id: "highlights",
						term: "Highlights video",
						definition:
							"Short edit of your best moments: goals, assists, saves, dribbles. The format scouts watch the most.",
					},
					{
						id: "full-match",
						term: "Full match",
						definition:
							"Complete footage of a game, useful to judge positioning, off-the-ball work and consistency.",
					},
					{
						id: "profile",
						term: "NFE profile",
						definition:
							"Public page presenting a player, coach, scout or club: position, club, city, biography and videos.",
						href: "/players",
					},
					{
						id: "jersey",
						term: "Jersey",
						definition:
							"Your NFE avatar showing your number and name, identifying you in the feed and comments.",
					},
					{
						id: "locker",
						term: "Locker",
						definition:
							"Row of recent posts from the members you follow, at the top of the home page.",
					},
					{
						id: "feed",
						term: "Feed",
						definition:
							"Stream of videos and photos posted by the community, ranked to help you discover new talent.",
					},
				],
			},
		],
	},
};

export type GlossaryTerm = {
	entry: GlossaryEntry;
	group: string;
	related: readonly GlossaryEntry[];
};

function locate(id: string) {
	for (const locale of ["fr", "en"] as const) {
		for (const [g, group] of glossary[locale].groups.entries()) {
			const e = group.entries.findIndex((entry) => entry.id === id);
			if (e !== -1) return { g, e };
		}
	}
	return null;
}

export function glossaryTerm(
	locale: keyof typeof glossary,
	id: string,
): GlossaryTerm | null {
	const position = locate(id);
	if (!position) return null;
	const group = glossary[locale].groups[position.g];
	const entry = group?.entries[position.e];
	if (!entry) return null;
	return {
		entry,
		group: group.title,
		related: group.entries.filter((other) => other.id !== entry.id),
	};
}

export function glossaryTermIds(locale: keyof typeof glossary) {
	return glossary[locale].groups.flatMap((group) =>
		group.entries.map((entry) => entry.id),
	);
}
