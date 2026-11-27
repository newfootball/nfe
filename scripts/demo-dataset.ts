// Demo content set for client demos (issue #148). Every identity is fictional.
// Pure: `buildDemo(now)` returns the rows the seed writes, with ids fixed so a
// re-run updates the same rows and dates relative to `now` so recency lists
// (Récents, Populaires, home activity) keep showing them.
import { createHash } from "node:crypto";
import { Permission, Role } from "node-appwrite";
import {
	CITY_PLACE_IDS,
	type DirectoryCity,
} from "../src/lib/directory-catalog";
import type { Level } from "../src/lib/profile-contract";

export const DEMO_LABEL = "demo";
export const DEMO_EMAIL_DOMAIN = "demo.example.com";

type UserType = "PLAYER" | "COACH" | "CLUB" | "RECRUITER";
type Foot = "LEFT" | "RIGHT";
type Position =
	| "GOALKEEPER"
	| "LEFT_BACK"
	| "CENTRE_MIDFIELDER"
	| "RIGHT_WINGER"
	| "STRIKER";

export type DemoAccount = {
	id: string;
	name: string;
	userType: UserType;
	city: DirectoryCity;
	position: Position[];
	foot: Foot[];
	age: number | null;
	level: Level | null;
	isOpen: boolean | null;
	verified: boolean;
	biography: string;
	videos: string[];
};

// [lon, lat], the order Appwrite point columns and profile_locations use.
export const CITY_POINTS: Record<DirectoryCity, [number, number]> = {
	paris: [2.3522, 48.8566],
	marseille: [5.3698, 43.2965],
	lyon: [4.8357, 45.764],
	toulouse: [1.4442, 43.6047],
	nice: [7.262, 43.7102],
	nantes: [-1.5536, 47.2184],
	strasbourg: [7.7521, 48.5734],
	montpellier: [3.8767, 43.6108],
	bordeaux: [-0.5792, 44.8378],
	lille: [3.0573, 50.6292],
};
const CITY_NAMES: Record<DirectoryCity, string> = {
	paris: "Paris, Île-de-France, France",
	marseille: "Marseille, Provence-Alpes-Côte d'Azur, France",
	lyon: "Lyon, Auvergne-Rhône-Alpes, France",
	toulouse: "Toulouse, Occitanie, France",
	nice: "Nice, Provence-Alpes-Côte d'Azur, France",
	nantes: "Nantes, Pays de la Loire, France",
	strasbourg: "Strasbourg, Grand Est, France",
	montpellier: "Montpellier, Occitanie, France",
	bordeaux: "Bordeaux, Nouvelle-Aquitaine, France",
	lille: "Lille, Hauts-de-France, France",
};

export const DEMO_ACCOUNTS: DemoAccount[] = [
	{
		id: "demo-yanis-belkacem",
		name: "Yanis Belkacem",
		userType: "PLAYER",
		city: "marseille",
		position: ["STRIKER"],
		foot: ["RIGHT"],
		age: 19,
		level: "NATIONAL",
		isOpen: true,
		verified: false,
		biography:
			"Attaquant pied droit, 19 ans. Appels en profondeur et finition dans la surface.",
		videos: [
			"Doublé contre l'US Estaque",
			"Frappe enroulée en lucarne",
			"Appel en profondeur et finition",
			"Reprise de volée à l'entraînement",
		],
	},
	{
		id: "demo-lucas-ferrand",
		name: "Lucas Ferrand",
		userType: "PLAYER",
		city: "lyon",
		position: ["CENTRE_MIDFIELDER"],
		foot: ["LEFT"],
		age: 21,
		level: "REGIONAL",
		isOpen: true,
		verified: false,
		biography:
			"Milieu relayeur gaucher, 21 ans. Je casse les lignes à la passe.",
		videos: [
			"Passe décisive entre les lignes",
			"Séquence de conservation sous pression",
			"Coup franc direct",
		],
	},
	{
		id: "demo-moussa-diakhaby",
		name: "Moussa Diakhaby",
		userType: "PLAYER",
		city: "lille",
		position: ["RIGHT_WINGER"],
		foot: ["RIGHT"],
		age: 18,
		level: "NATIONAL",
		isOpen: true,
		verified: false,
		biography: "Ailier droit, 18 ans. Vitesse, un contre un et centres.",
		videos: [
			"Dribble et centre en retrait",
			"Accélération sur 40 mètres",
			"But après un crochet",
		],
	},
	{
		id: "demo-theo-garnier",
		name: "Théo Garnier",
		userType: "PLAYER",
		city: "nantes",
		position: ["GOALKEEPER"],
		foot: ["RIGHT"],
		age: 22,
		level: "REGIONAL",
		isOpen: true,
		verified: false,
		biography: "Gardien de but, 22 ans. Jeu au pied et sorties aériennes.",
		videos: ["Double arrêt réflexe", "Penalty repoussé en fin de match"],
	},
	{
		id: "demo-ines-morel",
		name: "Inès Morel",
		userType: "PLAYER",
		city: "bordeaux",
		position: ["LEFT_BACK"],
		foot: ["LEFT"],
		age: 20,
		level: "NATIONAL",
		isOpen: false,
		verified: false,
		biography:
			"Latérale gauche, 20 ans. Montées offensives et centres du gauche.",
		videos: ["Tacle glissé et relance", "Centre du gauche pour le but"],
	},
	{
		id: "demo-karim-saidi",
		name: "Karim Saïdi",
		userType: "COACH",
		city: "marseille",
		position: [],
		foot: [],
		age: null,
		level: "REGIONAL",
		isOpen: null,
		verified: false,
		biography: "Entraîneur des U19. Pressing haut et jeu de transition.",
		videos: ["Atelier de pressing à six", "Exercice de transition rapide"],
	},
	{
		id: "demo-as-calanques-fc",
		name: "AS Calanques FC",
		userType: "CLUB",
		city: "marseille",
		position: [],
		foot: [],
		age: null,
		level: "REGIONAL",
		isOpen: null,
		verified: false,
		biography: "Club amateur marseillais, de l'école de foot aux seniors.",
		videos: ["Présentation du club"],
	},
	{
		id: "demo-claire-dubreuil",
		name: "Claire Dubreuil",
		userType: "RECRUITER",
		city: "paris",
		position: [],
		foot: [],
		age: null,
		level: null,
		isOpen: null,
		verified: true,
		biography: "Recruteuse. Je suis les jeunes talents du National.",
		videos: [],
	},
];

const yanis = "demo-yanis-belkacem",
	claire = "demo-claire-dubreuil";

// [follower, following]
export const DEMO_FOLLOWS: [string, string][] = [
	[claire, yanis],
	[claire, "demo-moussa-diakhaby"],
	[claire, "demo-ines-morel"],
	["demo-karim-saidi", yanis],
	["demo-karim-saidi", "demo-as-calanques-fc"],
	[yanis, "demo-as-calanques-fc"],
	[yanis, "demo-karim-saidi"],
	["demo-lucas-ferrand", yanis],
	["demo-moussa-diakhaby", "demo-lucas-ferrand"],
	["demo-theo-garnier", "demo-ines-morel"],
	["demo-as-calanques-fc", yanis],
];
// [liker, post owner, post index]
const LIKES: [string, string, number][] = [
	[claire, yanis, 0],
	[claire, yanis, 1],
	[claire, "demo-moussa-diakhaby", 0],
	["demo-karim-saidi", yanis, 0],
	["demo-karim-saidi", yanis, 2],
	["demo-lucas-ferrand", yanis, 0],
	["demo-moussa-diakhaby", yanis, 1],
	["demo-theo-garnier", yanis, 3],
	["demo-ines-morel", "demo-lucas-ferrand", 0],
	[yanis, "demo-lucas-ferrand", 1],
	[yanis, "demo-karim-saidi", 0],
	["demo-as-calanques-fc", yanis, 0],
	["demo-moussa-diakhaby", "demo-theo-garnier", 0],
	["demo-lucas-ferrand", "demo-moussa-diakhaby", 2],
	[claire, "demo-ines-morel", 1],
];
// [author, post owner, post index, content]
const COMMENTS: [string, string, number, string][] = [
	["demo-karim-saidi", yanis, 0, "Très bon timing sur l'appel, continue."],
	["demo-lucas-ferrand", yanis, 1, "Quelle frappe, propre !"],
	[yanis, "demo-lucas-ferrand", 0, "La passe est parfaite, merci frère."],
	["demo-ines-morel", "demo-moussa-diakhaby", 0, "Le crochet est superbe."],
	["demo-as-calanques-fc", "demo-karim-saidi", 0, "Belle séance, coach."],
	["demo-theo-garnier", yanis, 3, "Celle-là, je ne l'arrête pas."],
];
// [from, to, content]
const MESSAGES: [string, string, string][] = [
	[
		claire,
		yanis,
		"Bonjour Yanis, j'ai vu ton doublé contre l'Estaque. Tu es disponible pour un essai ce mois-ci ?",
	],
	[
		yanis,
		claire,
		"Bonjour Claire, merci ! Oui, je suis disponible les mercredis et samedis.",
	],
];

export type DemoRow = {
	tableId: string;
	rowId: string;
	data: Record<string, unknown>;
	permissions: string[];
};
export type DemoUser = { id: string; name: string; email: string };
export type Demo = { users: DemoUser[]; rows: DemoRow[] };

const DAY = 86_400_000,
	HOUR = 3_600_000;
const fold = (value: string) => value.normalize("NFC").toLocaleLowerCase("fr");
const publicRead = [Permission.read(Role.any())];
const ownerRead = (id: string) => [
	Permission.read(Role.user(id)),
	Permission.read(Role.label("admin")),
];

/** Same id the app gives a conversation (src/lib/messaging-db.server.ts). */
export function conversationId(a: string, b: string) {
	return createHash("sha256")
		.update(JSON.stringify(["conversation", ...[a, b].sort()]))
		.digest("hex")
		.slice(0, 36);
}
export const postId = (owner: string, index: number) =>
	`${owner.replace(/^demo-/, "demo-p-")}-${index + 1}`;
export const emailOf = (account: DemoAccount) =>
	`${account.id.replace(/^demo-/, "").replace(/-/g, ".")}@${DEMO_EMAIL_DOMAIN}`;
const short = (value: string) =>
	createHash("sha256").update(value).digest("hex").slice(0, 16);

function profileRows(a: DemoAccount, at: (ms: number) => string, i: number) {
	const createdAt = at(30 * DAY - i * HOUR);
	const point = CITY_POINTS[a.city];
	const birthYear = a.age === null ? null : 2026 - a.age;
	const profile = {
		name: a.name,
		nameFolded: fold(a.name),
		image: null,
		biography: a.biography,
		position: a.position,
		foot: a.foot,
		localisation: CITY_NAMES[a.city],
		userType: a.userType,
		isOnboarded: true,
		createdAt,
		updatedAt: createdAt,
		cityId: CITY_PLACE_IDS[a.city],
		cityCountry: "FR",
		cityLocation: null,
		level: a.level,
		isOpen: a.isOpen,
		birthYear,
		verifiedAt: a.verified ? createdAt : null,
	};
	return [
		{
			tableId: "profiles",
			rowId: a.id,
			data: profile,
			permissions: publicRead,
		},
		{
			tableId: "private_profiles",
			rowId: a.id,
			data: {
				role: "USER",
				birthday:
					birthYear === null ? null : `${birthYear}-03-14T00:00:00.000Z`,
				fullName: a.name,
				publicFields: birthYear === null ? [] : ["AGE"],
				scoutVerification: a.verified ? "VERIFIED" : null,
			},
			permissions: ownerRead(a.id),
		},
		{
			tableId: "profile_locations",
			rowId: a.id,
			data: {
				cityLocation: point,
				userType: a.userType,
				position: a.position,
				level: a.level,
				isOpen: a.isOpen,
				foot: a.foot,
				birthYear,
				createdAt,
			},
			permissions: ownerRead(a.id),
		},
	];
}

/** The full demo set, dated relative to `now`. Deterministic for a given `now`. */
export function buildDemo(now: Date): Demo {
	const base = now.getTime();
	const at = (ago: number) => new Date(base - ago).toISOString();
	const rows: DemoRow[] = [];
	const postAt = new Map<string, number>();
	DEMO_ACCOUNTS.forEach((a, i) => {
		rows.push(...profileRows(a, at, i));
		a.videos.forEach((title, v) => {
			const id = postId(a.id, v);
			const ago = (1 + ((i * 3 + v * 5) % 14)) * DAY + i * HOUR;
			postAt.set(id, ago);
			const createdAt = at(ago);
			rows.push({
				tableId: "posts",
				rowId: id,
				data: {
					slug: id,
					userId: a.id,
					title,
					titleFolded: fold(title),
					description: `${title}. ${a.name}, ${CITY_NAMES[a.city].split(",")[0]}.`,
					descriptionFolded: fold(
						`${title}. ${a.name}, ${CITY_NAMES[a.city].split(",")[0]}.`,
					),
					type: null,
					status: "PUBLISHED",
					createdAt,
					updatedAt: createdAt,
					publishedAt: createdAt,
					expiresAt: null,
					validatedAt: null,
				},
				permissions: publicRead,
			});
		});
	});
	const after = (post: string, hours: number) =>
		at(Math.max((postAt.get(post) ?? DAY) - hours * HOUR, HOUR));
	DEMO_FOLLOWS.forEach(([from, to], i) => {
		const createdAt = at((20 - i) * DAY);
		rows.push({
			tableId: "follows",
			rowId: `demo-f-${short(`${from}>${to}`)}`,
			data: {
				followerId: from,
				followingId: to,
				createdAt,
				updatedAt: createdAt,
			},
			permissions: publicRead,
		});
	});
	LIKES.forEach(([user, owner, index], i) => {
		const post = postId(owner, index);
		const createdAt = after(post, 2 + i);
		rows.push({
			tableId: "likes",
			rowId: `demo-l-${short(`${user}>${post}`)}`,
			data: { userId: user, postId: post, createdAt, updatedAt: createdAt },
			permissions: [],
		});
	});
	COMMENTS.forEach(([user, owner, index, content], i) => {
		const post = postId(owner, index);
		const createdAt = after(post, 3 + i);
		rows.push({
			tableId: "comments",
			rowId: `demo-c-${short(`${user}>${post}>${i}`)}`,
			data: {
				userId: user,
				postId: post,
				content,
				createdAt,
				updatedAt: createdAt,
			},
			permissions: [],
		});
	});
	const conversation = conversationId(claire, yanis);
	const thread = MESSAGES.map(([from, to, content], i) => {
		const createdAt = at((2 - i) * DAY + HOUR);
		const id = `demo-m-${short(`${conversation}>${i}`)}`;
		rows.push({
			tableId: "messages",
			rowId: id,
			data: {
				fromUserId: from,
				toUserId: to,
				content,
				readAt: i < MESSAGES.length - 1 ? createdAt : null,
				createdAt,
				updatedAt: createdAt,
			},
			permissions: [
				Permission.read(Role.user(from)),
				Permission.read(Role.user(to)),
			],
		});
		return { id, at: createdAt };
	});
	const [participantA, participantB] = [claire, yanis].sort();
	const last = thread.at(-1);
	if (last)
		rows.push({
			tableId: "message_conversations",
			rowId: conversation,
			data: {
				participantA,
				participantB,
				latestId: last.id,
				latestAt: last.at,
			},
			permissions: [
				Permission.read(Role.user(String(participantA))),
				Permission.read(Role.user(String(participantB))),
			],
		});
	return {
		users: DEMO_ACCOUNTS.map((a) => ({
			id: a.id,
			name: a.name,
			email: emailOf(a),
		})),
		rows,
	};
}

export const demoAccountIds = () => DEMO_ACCOUNTS.map((a) => a.id);
