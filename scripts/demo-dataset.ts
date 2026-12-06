// Demo content set for client demos (issue #148). Every identity is fictional.
// Pure: `buildDemo(now)` returns the rows the seed writes, with ids fixed so a
// re-run updates the same rows and dates relative to `now` so recency lists
// keep showing them. No posts: a post without media renders as an empty card,
// so demo videos are published through the app as each demo account.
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
	DEMO_ACCOUNTS.forEach((a, i) => {
		rows.push(...profileRows(a, at, i));
	});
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
