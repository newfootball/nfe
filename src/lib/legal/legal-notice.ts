import { legalEntity, sellsOffers } from "./entity";
import type { LegalBlock, LegalDocument, Localized } from "./types";

const e = legalEntity.fr;
const n = legalEntity.en;
const company = sellsOffers();

const publisherFr: LegalBlock[] = company
	? [
			`Le site ${e.site} et l'application NFE sont édités par :`,
			{
				list: [
					`Dénomination : ${e.companyName}`,
					`Forme juridique : ${e.legalForm}`,
					`Capital social : ${e.shareCapital}`,
					`Immatriculation : ${e.registration}`,
					`TVA intracommunautaire : ${e.vatNumber}`,
					`Siège social : ${e.address}`,
					`Adresse électronique : ${e.email}`,
				],
			},
		]
	: [
			`Le site ${e.site} et l'application NFE sont édités par une personne physique, à titre non professionnel.`,
			`Conformément à l'article 6-III-2 de la loi n° 2004-575 du 21 juin 2004 (LCEN), l'éditeur a choisi de préserver son anonymat : ses éléments d'identification personnels ont été communiqués à l'hébergeur mentionné ci-dessous.`,
			`Contact de l'éditeur : ${e.email}.`,
		];

const publisherEn: LegalBlock[] = company
	? [
			`The website ${n.site} and the NFE application are published by:`,
			{
				list: [
					`Name: ${n.companyName}`,
					`Legal form: ${n.legalForm}`,
					`Share capital: ${n.shareCapital}`,
					`Registration: ${n.registration}`,
					`EU VAT number: ${n.vatNumber}`,
					`Registered office: ${n.address}`,
					`Email: ${n.email}`,
				],
			},
		]
	: [
			`The website ${n.site} and the NFE application are published by a private individual, on a non-professional basis.`,
			`In accordance with article 6-III-2 of French law no. 2004-575 of 21 June 2004 (LCEN), the publisher has chosen to remain anonymous: their personal identification details have been provided to the host named below.`,
			`Publisher contact: ${n.email}.`,
		];

const directorFr = company
	? `Le directeur de la publication est ${e.publicationDirector}, joignable à l'adresse ${e.email}.`
	: `Le directeur de la publication est l'éditeur du site, joignable à l'adresse ${e.email}.`;
const directorEn = company
	? `The publication director is ${n.publicationDirector}, reachable at ${n.email}.`
	: `The publication director is the site publisher, reachable at ${n.email}.`;

export const legalNotice: Localized<LegalDocument> = {
	fr: {
		title: "Mentions légales",
		description:
			"Mentions légales de NFE — Next Football Experience : éditeur, directeur de la publication, hébergement, propriété intellectuelle et contact.",
		intro:
			"Conformément aux articles 6-III et 19 de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l'économie numérique (LCEN), les informations suivantes sont portées à la connaissance des utilisateurs du site.",
		sections: [
			{
				id: "editeur",
				title: "1. Éditeur du site",
				blocks: publisherFr,
			},
			{
				id: "directeur-publication",
				title: "2. Directeur de la publication",
				blocks: [directorFr],
			},
			{
				id: "hebergement",
				title: "3. Hébergement",
				blocks: [
					"Le site et ses données sont hébergés par :",
					{
						list: [
							`Application et base de données : ${e.host.name}, ${e.host.address} — ${e.host.contact}`,
							`Fichiers médias (photos et vidéos) : ${e.mediaHost.name}, ${e.mediaHost.address}, centre de données ${e.mediaHost.region}`,
						],
					},
				],
			},
			{
				id: "propriete-intellectuelle",
				title: "4. Propriété intellectuelle",
				blocks: [
					"La structure du site, sa charte graphique, ses logos, sa marque NFE, ses textes éditoriaux et son code sont la propriété exclusive de l'éditeur ou font l'objet d'une autorisation d'utilisation. Toute reproduction, représentation ou adaptation, totale ou partielle, sans autorisation écrite préalable est interdite et constitue une contrefaçon sanctionnée par les articles L.335-2 et suivants du Code de la propriété intellectuelle.",
					"Les contenus publiés par les utilisateurs (vidéos, photos, textes) restent la propriété de leurs auteurs, qui accordent à l'éditeur la licence décrite dans les conditions générales d'utilisation.",
				],
			},
			{
				id: "responsabilite",
				title: "5. Responsabilité",
				blocks: [
					"L'éditeur s'efforce d'assurer l'exactitude et la mise à jour des informations diffusées, sans pouvoir garantir l'absence d'erreur ou d'interruption. En sa qualité d'hébergeur des contenus publiés par les utilisateurs, l'éditeur n'en contrôle pas le contenu a priori ; il agit promptement pour retirer tout contenu manifestement illicite qui lui est notifié.",
					"Les liens hypertextes vers des sites tiers n'engagent pas la responsabilité de l'éditeur, qui n'exerce aucun contrôle sur leur contenu.",
				],
			},
			{
				id: "signalement",
				title: "6. Signalement d'un contenu illicite",
				blocks: [
					`Tout contenu illicite peut être signalé depuis la fonction « Signaler » de la plateforme ou par courriel à ${e.email}, en précisant : la date de la notification, l'identité du notifiant, la description et l'adresse (URL) du contenu litigieux, ainsi que les motifs pour lesquels il doit être retiré, conformément à l'article 6-I-5 de la LCEN et au règlement (UE) 2022/2065 sur les services numériques (DSA).`,
				],
			},
			{
				id: "donnees-personnelles",
				title: "7. Données personnelles et cookies",
				blocks: [
					"Le traitement des données personnelles est décrit dans la politique de confidentialité et l'usage des cookies et traceurs dans la politique cookies, accessibles depuis le pied de page.",
				],
			},
			{
				id: "credits",
				title: "8. Crédits",
				blocks: [
					"Conception et développement : NFE. Polices : Barlow, Barlow Condensed et Oswald (SIL Open Font License).",
				],
			},
		],
	},
	en: {
		title: "Legal notice",
		description:
			"Legal notice of NFE — Next Football Experience: publisher, publication director, hosting, intellectual property and contact.",
		intro:
			"In accordance with articles 6-III and 19 of French law no. 2004-575 of 21 June 2004 on confidence in the digital economy (LCEN), users of the site are informed of the following.",
		sections: [
			{
				id: "publisher",
				title: "1. Publisher",
				blocks: publisherEn,
			},
			{
				id: "publication-director",
				title: "2. Publication director",
				blocks: [directorEn],
			},
			{
				id: "hosting",
				title: "3. Hosting",
				blocks: [
					"The site and its data are hosted by:",
					{
						list: [
							`Application and database: ${n.host.name}, ${n.host.address} — ${n.host.contact}`,
							`Media files (photos and videos): ${n.mediaHost.name}, ${n.mediaHost.address}, data centre ${n.mediaHost.region}`,
						],
					},
				],
			},
			{
				id: "intellectual-property",
				title: "4. Intellectual property",
				blocks: [
					"The site structure, visual identity, logos, the NFE brand, editorial texts and code are the exclusive property of the publisher or used under licence. Any reproduction, representation or adaptation, in whole or in part, without prior written consent is prohibited and constitutes infringement under articles L.335-2 et seq. of the French Intellectual Property Code.",
					"Content published by users (videos, photos, texts) remains the property of its authors, who grant the publisher the licence described in the terms of use.",
				],
			},
			{
				id: "liability",
				title: "5. Liability",
				blocks: [
					"The publisher strives to keep the information on the site accurate and up to date but cannot guarantee it is free of errors or interruptions. As host of user-generated content, the publisher does not review it beforehand; it acts promptly to remove any manifestly unlawful content notified to it.",
					"Links to third-party sites do not engage the publisher's liability, as it has no control over their content.",
				],
			},
			{
				id: "reporting",
				title: "6. Reporting unlawful content",
				blocks: [
					`Unlawful content can be reported through the "Report" feature of the platform or by email to ${n.email}, stating the date of the notice, the identity of the notifier, a description and the URL of the content, and the reasons why it should be removed, in accordance with article 6-I-5 of the LCEN and Regulation (EU) 2022/2065 (Digital Services Act).`,
				],
			},
			{
				id: "personal-data",
				title: "7. Personal data and cookies",
				blocks: [
					"Personal data processing is described in the privacy policy, and the use of cookies and trackers in the cookie policy, both available from the footer.",
				],
			},
			{
				id: "credits",
				title: "8. Credits",
				blocks: [
					"Design and development: NFE. Fonts: Barlow, Barlow Condensed and Oswald (SIL Open Font License).",
				],
			},
		],
	},
};
