import { legalEntity, sellsOffers } from "./entity";
import type { LegalDocument, Localized } from "./types";

const e = legalEntity.fr;
const n = legalEntity.en;
const company = sellsOffers();

export const terms: Localized<LegalDocument> = {
	fr: {
		title: "Conditions générales d'utilisation",
		description:
			"Conditions générales d'utilisation de NFE : inscription, profils, publication de vidéos, règles de la communauté, modération et responsabilités.",
		intro: `Les présentes conditions générales d'utilisation (« CGU ») régissent l'accès et l'utilisation du site ${e.site} et de l'application NFE (le « Service »), édités par ${company ? e.companyName : "un particulier (voir les mentions légales)"}. Elles constituent un contrat entre vous et NFE.`,
		sections: [
			{
				id: "objet",
				title: "1. Objet du Service",
				blocks: [
					"NFE est un réseau social dédié au football amateur. Il permet aux joueurs, entraîneurs, recruteurs, clubs et passionnés de créer un profil, de publier des vidéos et des photos, de suivre d'autres membres, d'échanger par messagerie et d'être découverts grâce aux annuaires et à la recherche.",
				],
			},
			{
				id: "acceptation",
				title: "2. Acceptation des CGU",
				blocks: [
					"La création d'un compte vaut acceptation pleine et entière des présentes CGU et de la politique de confidentialité. La simple consultation des pages publiques est également soumise aux CGU. Si vous n'acceptez pas ces conditions, vous ne devez pas utiliser le Service.",
				],
			},
			{
				id: "inscription",
				title: "3. Inscription et compte",
				blocks: [
					{
						list: [
							"L'inscription est gratuite. Elle est ouverte à toute personne âgée d'au moins 15 ans ; en dessous, l'accord d'un titulaire de l'autorité parentale est requis.",
							"Vous vous engagez à fournir des informations exactes et à les tenir à jour. L'usurpation de l'identité d'un joueur, d'un club ou de toute autre personne est interdite.",
							"Vos identifiants sont personnels et confidentiels. Toute action effectuée depuis votre compte est réputée faite par vous ; signalez sans délai toute utilisation non autorisée.",
							"Un club ou une structure ne peut être représenté que par une personne dûment habilitée.",
						],
					},
				],
			},
			{
				id: "contenus",
				title: "4. Contenus publiés par les utilisateurs",
				blocks: [
					"Vous restez propriétaire des contenus que vous publiez (vidéos, photos, textes, commentaires, messages). En les publiant, vous concédez à NFE une licence non exclusive, gratuite et mondiale de les héberger, reproduire, adapter techniquement (compression, formats, vignettes) et diffuser sur le Service et ses partages, pour la durée de leur mise en ligne augmentée du délai technique de suppression.",
					"Vous garantissez détenir l'ensemble des droits nécessaires, notamment l'accord des personnes reconnaissables dans vos vidéos (droit à l'image) et, pour les mineurs, celui de leurs représentants légaux, ainsi que les droits sur les musiques et images de tiers.",
					"Vous pouvez supprimer vos contenus à tout moment. Les contenus supprimés peuvent subsister brièvement dans les sauvegardes techniques.",
				],
			},
			{
				id: "regles",
				title: "5. Règles de la communauté",
				blocks: [
					"Il est interdit de publier ou de faire via le Service :",
					{
						list: [
							"des contenus illicites, violents, haineux, discriminatoires, pornographiques ou portant atteinte à la dignité humaine ;",
							"du harcèlement, des menaces, de l'intimidation ou des insultes envers d'autres membres, arbitres, joueurs ou clubs ;",
							"des contenus portant atteinte à la vie privée ou au droit à l'image d'autrui, en particulier de mineurs ;",
							"des contrefaçons (retransmissions de matchs professionnels, musiques, logos sans autorisation) ;",
							"de la publicité ou du démarchage non sollicité, des arnaques, de fausses offres d'essai ou de recrutement, ou toute demande d'argent en échange d'un essai ;",
							"des virus, scripts malveillants, collectes automatisées de données (scraping) ou toute tentative de contourner la sécurité du Service ;",
							"l'usurpation d'identité ou la création de faux comptes.",
						],
					},
				],
			},
			{
				id: "moderation",
				title: "6. Signalement et modération",
				blocks: [
					`Tout membre peut signaler une publication via la fonction « Signaler », et tout contenu ou compte par courriel à ${e.email}. NFE examine les signalements avec diligence et peut, selon la gravité, retirer un contenu, restreindre sa visibilité, suspendre ou supprimer un compte. La décision est motivée et vous pouvez la contester en répondant à la notification ou en écrivant à ${e.email}, conformément au règlement (UE) 2022/2065 (DSA).`,
				],
			},
			{
				id: "recrutement",
				title: "7. Mises en relation et recrutement",
				blocks: [
					"NFE facilite les contacts entre joueurs, entraîneurs, recruteurs et clubs mais n'intervient pas dans les relations qui en découlent. NFE n'est ni agent sportif ni intermédiaire au sens du Code du sport et ne garantit aucun essai, recrutement, licence ou contrat. Restez prudent : aucun essai sérieux ne nécessite de paiement préalable.",
				],
			},
			{
				id: "offres-payantes",
				title: "8. Offres payantes",
				blocks: [
					company
						? "Certaines fonctionnalités peuvent être proposées contre paiement. Leur souscription est régie par les conditions générales de vente (CGV), qui complètent les présentes CGU."
						: "Le Service est actuellement entièrement gratuit. Si des fonctionnalités payantes sont proposées à l'avenir, leur souscription sera régie par des conditions générales de vente publiées au préalable.",
				],
			},
			{
				id: "disponibilite",
				title: "9. Disponibilité du Service",
				blocks: [
					"NFE s'efforce de rendre le Service accessible en permanence mais ne peut garantir une disponibilité continue. Des interruptions peuvent intervenir pour maintenance, mise à jour ou cas de force majeure. NFE peut faire évoluer ses fonctionnalités à tout moment.",
				],
			},
			{
				id: "responsabilite",
				title: "10. Responsabilité",
				blocks: [
					"Vous êtes seul responsable des contenus que vous publiez et de l'usage que vous faites du Service. NFE, en sa qualité d'hébergeur, n'est responsable des contenus des utilisateurs que s'il n'a pas agi promptement pour les retirer après en avoir eu connaissance. Dans les limites autorisées par la loi, NFE ne saurait être tenu responsable des dommages indirects résultant de l'utilisation du Service.",
				],
			},
			{
				id: "resiliation",
				title: "11. Suppression du compte et résiliation",
				blocks: [
					"Vous pouvez supprimer votre compte à tout moment depuis « Profil › Sécurité du compte ». En cas de manquement grave ou répété aux CGU, NFE peut suspendre ou supprimer votre compte, après notification motivée sauf urgence ou obligation légale.",
				],
			},
			{
				id: "modifications",
				title: "12. Modification des CGU",
				blocks: [
					"NFE peut modifier les CGU. Les membres sont informés de toute modification substantielle au moins 15 jours avant son entrée en vigueur. La poursuite de l'utilisation du Service après cette date vaut acceptation ; à défaut, vous pouvez supprimer votre compte.",
				],
			},
			{
				id: "droit-applicable",
				title: "13. Droit applicable et litiges",
				blocks: [
					`Les présentes CGU sont soumises au droit français. En cas de litige, une solution amiable sera recherchée avant toute action.${company ? " Le consommateur peut recourir gratuitement à un médiateur de la consommation (voir CGV)." : ""} À défaut, les tribunaux français compétents seront saisis, sous réserve des règles d'ordre public protectrices du consommateur.`,
				],
			},
			{
				id: "contact",
				title: "14. Contact",
				blocks: [`Pour toute question relative aux CGU : ${e.email}.`],
			},
		],
	},
	en: {
		title: "Terms of use",
		description:
			"NFE terms of use: sign-up, profiles, video posting, community rules, moderation and liability.",
		intro: `These terms of use ("Terms") govern access to and use of ${n.site} and the NFE application (the "Service"), published by ${company ? n.companyName : "a private individual (see the legal notice)"}. They form a contract between you and NFE.`,
		sections: [
			{
				id: "purpose",
				title: "1. The Service",
				blocks: [
					"NFE is a social network dedicated to grassroots football. Players, coaches, scouts, clubs and fans can create a profile, post videos and photos, follow other members, chat through private messages and get discovered through directories and search.",
				],
			},
			{
				id: "acceptance",
				title: "2. Acceptance",
				blocks: [
					"Creating an account means you fully accept these Terms and the privacy policy. Browsing public pages is also subject to these Terms. If you do not accept them, do not use the Service.",
				],
			},
			{
				id: "account",
				title: "3. Sign-up and account",
				blocks: [
					{
						list: [
							"Sign-up is free and open to anyone aged 15 or over; younger users need the consent of a holder of parental authority.",
							"You must provide accurate information and keep it up to date. Impersonating a player, a club or anyone else is prohibited.",
							"Your credentials are personal and confidential. Any action taken from your account is deemed to be yours; report any unauthorised use immediately.",
							"A club or organisation may only be represented by a duly authorised person.",
						],
					},
				],
			},
			{
				id: "content",
				title: "4. User content",
				blocks: [
					"You keep ownership of the content you post (videos, photos, texts, comments, messages). By posting it, you grant NFE a non-exclusive, royalty-free, worldwide licence to host, reproduce, technically adapt (compression, formats, thumbnails) and display it on the Service and its shares, for as long as it is online plus the technical deletion period.",
					"You warrant that you hold all necessary rights, including the consent of identifiable people in your videos (image rights) and, for minors, of their legal guardians, as well as rights to third-party music and footage.",
					"You can delete your content at any time. Deleted content may briefly remain in technical backups.",
				],
			},
			{
				id: "rules",
				title: "5. Community rules",
				blocks: [
					"You must not post or do the following through the Service:",
					{
						list: [
							"unlawful, violent, hateful, discriminatory or pornographic content, or content harming human dignity;",
							"harassment, threats, intimidation or insults towards members, referees, players or clubs;",
							"content infringing the privacy or image rights of others, especially minors;",
							"infringing content (professional match broadcasts, music, logos without permission);",
							"unsolicited advertising or solicitation, scams, fake trial or recruitment offers, or any request for money in exchange for a trial;",
							"viruses, malicious scripts, automated data collection (scraping) or any attempt to bypass the Service's security;",
							"impersonation or fake accounts.",
						],
					},
				],
			},
			{
				id: "moderation",
				title: "6. Reporting and moderation",
				blocks: [
					`Any member can report a post through the "Report" feature, and any content or account by email to ${n.email}. NFE reviews reports diligently and may, depending on severity, remove content, limit its visibility, suspend or delete an account. Decisions are reasoned and you may appeal by replying to the notification or writing to ${n.email}, in accordance with Regulation (EU) 2022/2065 (DSA).`,
				],
			},
			{
				id: "recruitment",
				title: "7. Connections and recruitment",
				blocks: [
					"NFE facilitates contact between players, coaches, scouts and clubs but takes no part in the resulting relationships. NFE is not a sports agent or intermediary and guarantees no trial, signing, licence or contract. Stay careful: no genuine trial requires upfront payment.",
				],
			},
			{
				id: "paid-offers",
				title: "8. Paid offers",
				blocks: [
					company
						? "Some features may be offered for a fee. Subscriptions are governed by the terms of sale, which supplement these Terms."
						: "The Service is currently entirely free. If paid features are offered in the future, subscribing to them will be governed by terms of sale published beforehand.",
				],
			},
			{
				id: "availability",
				title: "9. Availability",
				blocks: [
					"NFE strives to keep the Service available at all times but cannot guarantee uninterrupted access. Interruptions may occur for maintenance, updates or force majeure. NFE may change its features at any time.",
				],
			},
			{
				id: "liability",
				title: "10. Liability",
				blocks: [
					"You are solely responsible for the content you post and how you use the Service. As a hosting provider, NFE is only liable for user content if it failed to act promptly to remove it after becoming aware of it. To the extent permitted by law, NFE is not liable for indirect damages arising from use of the Service.",
				],
			},
			{
				id: "termination",
				title: "11. Account deletion and termination",
				blocks: [
					'You can delete your account at any time from "Profile › Account security". In case of serious or repeated breach of these Terms, NFE may suspend or delete your account after a reasoned notice, except in emergencies or where required by law.',
				],
			},
			{
				id: "changes",
				title: "12. Changes",
				blocks: [
					"NFE may amend these Terms. Members are informed of substantial changes at least 15 days before they take effect. Continuing to use the Service after that date means you accept them; otherwise you may delete your account.",
				],
			},
			{
				id: "governing-law",
				title: "13. Governing law and disputes",
				blocks: [
					`These Terms are governed by French law. In case of dispute, an amicable solution will be sought first.${company ? " Consumers may use a consumer mediator free of charge (see Terms of sale)." : ""} Failing that, the competent French courts have jurisdiction, subject to mandatory consumer protection rules.`,
				],
			},
			{
				id: "contact",
				title: "14. Contact",
				blocks: [`For any question about these Terms: ${n.email}.`],
			},
		],
	},
};
