import { legalEntity, sellsOffers } from "./entity";
import type { LegalDocument, Localized } from "./types";

const e = legalEntity.fr;
const n = legalEntity.en;
const company = sellsOffers();
const controllerFr = company ? e.companyName : "l'éditeur de NFE";
const controllerEn = company ? n.companyName : "the publisher of NFE";

export const privacy: Localized<LegalDocument> = {
	fr: {
		title: "Politique de confidentialité",
		description:
			"Comment NFE collecte, utilise et protège vos données personnelles : finalités, bases légales, durées de conservation, destinataires et droits RGPD.",
		intro: `Cette politique explique comment ${controllerFr} (« NFE », « nous »), responsable de traitement, traite les données personnelles des utilisateurs de ${e.site} et de l'application NFE, conformément au règlement (UE) 2016/679 (RGPD) et à la loi « Informatique et Libertés » du 6 janvier 1978 modifiée.`,
		sections: [
			{
				id: "responsable",
				title: "1. Responsable de traitement",
				blocks: [
					company
						? `${e.companyName}, ${e.address}. Pour toute question relative à vos données : ${e.privacyEmail}.`
						: `L'éditeur du site, personne physique agissant à titre non professionnel (voir les mentions légales). Pour toute question relative à vos données : ${e.privacyEmail}.`,
				],
			},
			{
				id: "donnees",
				title: "2. Données que nous collectons",
				blocks: [
					{
						list: [
							"Données de compte : adresse e-mail, mot de passe (stocké sous forme chiffrée par hachage), identifiant de connexion Google si vous l'utilisez, langue préférée.",
							"Données de profil : nom ou pseudonyme, nom complet, type de profil (joueur, entraîneur, recruteur, club, supporter), ville, date de naissance, poste, pied fort, taille, poids, sexe et type de contrat du joueur, numéro de licence, numéro de maillot, club, effectif du club et fonction au sein du club, biographie, photo.",
							"Contenus : vidéos, photos, titres, descriptions, commentaires, mentions « j'aime », favoris, abonnements et messages privés.",
							"Données de sécurité et de modération : signalements, décisions de modération.",
							"Données techniques : journaux de connexion expurgés (date, chemin, code de réponse, durée), adresse IP le temps nécessaire à la sécurité, type de navigateur.",
							"Mesure d'audience : statistiques agrégées et anonymes (pages vues, provenance, type d'appareil) collectées sans cookie.",
							"Enregistrement des sessions, uniquement avec votre accord : clics, défilement, mouvements et pages consultées.",
							"Données de paiement, si vous souscrivez une offre payante : elles sont traitées directement par notre prestataire de paiement ; nous ne conservons que la référence de transaction et l'historique de facturation.",
						],
					},
					"Les champs obligatoires sont signalés lors de l'inscription. NFE n'est pas destiné aux enfants de moins de 15 ans : l'inscription leur est fermée.",
				],
			},
			{
				id: "finalites",
				title: "3. Finalités et bases légales",
				blocks: [
					{
						table: {
							head: ["Finalité", "Base légale"],
							rows: [
								[
									"Créer et gérer votre compte, afficher votre profil public",
									"Exécution du contrat (CGU)",
								],
								[
									"Publier et diffuser vos contenus, messagerie, notifications",
									"Exécution du contrat (CGU)",
								],
								[
									"Gérer les abonnements payants, la facturation et la comptabilité",
									"Exécution du contrat (CGV) et obligation légale",
								],
								[
									"Sécuriser le service, prévenir la fraude, modérer les contenus",
									"Intérêt légitime et obligation légale (DSA, LCEN)",
								],
								[
									"Mesurer l'audience de manière anonyme pour améliorer le service",
									"Intérêt légitime",
								],
								[
									"Permettre aux recruteurs et clubs vérifiés de trouver un joueur selon sa taille, son poids, son sexe, son contrat et le fait qu'il soit licencié",
									"Consentement (retirable à tout moment)",
								],
								[
									"Enregistrer les sessions de navigation pour corriger les bugs et améliorer l'ergonomie",
									"Consentement (retirable à tout moment)",
								],
								[
									"Répondre à vos demandes et à l'exercice de vos droits",
									"Obligation légale",
								],
							],
						},
					},
				],
			},
			{
				id: "public",
				title: "4. Ce qui est public",
				blocks: [
					"Votre profil (nom, photo, type de profil, ville, poste, club, biographie) et vos publications sont visibles par tous, y compris par les moteurs de recherche. Votre adresse e-mail, votre date de naissance exacte, votre taille, votre poids, votre sexe, votre contrat, vos messages privés et vos paramètres ne sont jamais publics. Vous pouvez modifier ou supprimer vos contenus à tout moment.",
					"Si vous êtes joueur, vous pouvez accepter, dans votre profil, que les recruteurs et clubs vérifiés filtrent leurs recherches selon votre taille, votre poids, votre sexe, votre contrat et le fait que vous soyez licencié. Cette option est désactivée par défaut. Les valeurs et votre numéro de licence ne leur sont pas affichés, mais votre présence dans les résultats leur indique que vous correspondez aux critères choisis. Si vous désactivez l'option, ces informations sont retirées de la recherche.",
				],
			},
			{
				id: "destinataires",
				title: "5. Destinataires et sous-traitants",
				blocks: [
					"En dehors de ce que décrit la section 4, vos données sont accessibles aux seules équipes habilitées de NFE et à nos sous-traitants, tenus contractuellement à la confidentialité :",
					{
						list: [
							`Hébergement de l'application et de la base de données : ${e.host.name}.`,
							`Stockage des médias : ${e.mediaHost.name}, centre de données ${e.mediaHost.region}.`,
							`Mesure d'audience et, avec votre accord, enregistrement des sessions : ${e.analytics}.`,
							"Connexion avec Google (facultative) : Google Ireland Limited, uniquement si vous choisissez ce mode de connexion.",
							"Paiement (offres payantes) : notre prestataire de paiement certifié PCI-DSS.",
						],
					},
					"Nous ne vendons ni ne louons vos données. Elles peuvent être communiquées aux autorités sur réquisition légale.",
				],
			},
			{
				id: "transferts",
				title: "6. Transferts hors Union européenne",
				blocks: [
					"Les données sont hébergées dans l'Union européenne. Lorsqu'un sous-traitant relève d'un pays tiers (par exemple une société mère américaine), le transfert est encadré par une décision d'adéquation (EU-US Data Privacy Framework) ou par les clauses contractuelles types de la Commission européenne.",
				],
			},
			{
				id: "conservation",
				title: "7. Durées de conservation",
				blocks: [
					{
						list: [
							"Compte et profil : pendant toute la durée d'utilisation, puis suppression à la clôture du compte.",
							"Compte inactif : peut être supprimé après 3 ans sans connexion, après information préalable.",
							"Contenus publiés : jusqu'à leur suppression par vous ou la clôture du compte.",
							"Journaux techniques et de sécurité : 12 mois maximum.",
							`Enregistrements de session (avec votre consentement) : ${e.replayRetention}.`,
							"Données de facturation : 10 ans (article L.123-22 du Code de commerce).",
							"Données de modération liées à un signalement : 6 mois après la décision, sauf contentieux.",
						],
					},
				],
			},
			{
				id: "droits",
				title: "8. Vos droits",
				blocks: [
					"Vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation, de portabilité et d'opposition, ainsi que du droit de définir des directives relatives au sort de vos données après votre décès.",
					"Depuis « Profil › Sécurité du compte », vous pouvez télécharger une copie de vos données au format JSON (profil, métadonnées de vos publications, liens vers vos médias, commentaires, mentions j'aime, favoris, abonnements et messages privés). La copie est préparée en arrière-plan, reste disponible 7 jours via un lien de téléchargement à durée limitée réservé à votre session, puis est supprimée ; une demande est possible toutes les 24 heures.",
					`Vous pouvez supprimer votre compte directement depuis « Profil › Sécurité du compte », ou exercer vos droits par courriel à ${e.privacyEmail}. Une réponse vous sera apportée dans un délai d'un mois. Un justificatif d'identité peut vous être demandé en cas de doute raisonnable.`,
					"Si vous estimez que vos droits ne sont pas respectés, vous pouvez introduire une réclamation auprès de la CNIL (www.cnil.fr, 3 place de Fontenoy, 75007 Paris).",
				],
			},
			{
				id: "securite",
				title: "9. Sécurité",
				blocks: [
					"Nous mettons en œuvre des mesures techniques et organisationnelles adaptées : chiffrement des échanges (HTTPS), mots de passe hachés, cookies de session sécurisés, accès restreints aux données, journaux expurgés de toute donnée sensible et URL de médias signées à durée limitée. Aucune méthode de transmission ou de stockage n'étant totalement sûre, nous vous notifierons toute violation de données susceptible d'engendrer un risque élevé pour vos droits.",
				],
			},
			{
				id: "cookies",
				title: "10. Cookies",
				blocks: [
					"NFE n'utilise que des cookies strictement nécessaires et une mesure d'audience sans cookie. Le détail figure dans la politique cookies.",
				],
			},
			{
				id: "modifications",
				title: "11. Modifications",
				blocks: [
					"Cette politique peut évoluer. En cas de modification substantielle, vous en serez informé par une notification ou un e-mail avant son entrée en vigueur.",
				],
			},
		],
	},
	en: {
		title: "Privacy policy",
		description:
			"How NFE collects, uses and protects your personal data: purposes, legal bases, retention periods, recipients and your GDPR rights.",
		intro: `This policy explains how ${controllerEn} ("NFE", "we"), as data controller, processes the personal data of users of ${n.site} and the NFE application, in accordance with Regulation (EU) 2016/679 (GDPR) and the amended French Data Protection Act of 6 January 1978.`,
		sections: [
			{
				id: "controller",
				title: "1. Data controller",
				blocks: [
					company
						? `${n.companyName}, ${n.address}. For any question about your data: ${n.privacyEmail}.`
						: `The site publisher, a private individual acting on a non-professional basis (see the legal notice). For any question about your data: ${n.privacyEmail}.`,
				],
			},
			{
				id: "data",
				title: "2. Data we collect",
				blocks: [
					{
						list: [
							"Account data: email address, password (stored as a salted hash), Google sign-in identifier if you use it, preferred language.",
							"Profile data: name or nickname, full name, profile type (player, coach, scout, club, fan), city, date of birth, position, strong foot, player height, weight, sex and contract type, licence number, shirt number, club, club size and role, biography, photo.",
							"Content: videos, photos, titles, descriptions, comments, likes, favourites, follows and private messages.",
							"Safety and moderation data: reports, moderation decisions.",
							"Technical data: redacted access logs (date, path, status code, duration), IP address for as long as security requires, browser type.",
							"Audience measurement: aggregated, anonymous statistics (page views, referrer, device type) collected without cookies.",
							"Session recording, only with your consent: clicks, scrolling, movements and pages viewed.",
							"Payment data, if you subscribe to a paid offer: processed directly by our payment provider; we only keep the transaction reference and billing history.",
						],
					},
					"Mandatory fields are marked at sign-up. NFE is not intended for children under 15, who may not sign up.",
				],
			},
			{
				id: "purposes",
				title: "3. Purposes and legal bases",
				blocks: [
					{
						table: {
							head: ["Purpose", "Legal basis"],
							rows: [
								[
									"Create and manage your account, display your public profile",
									"Performance of contract (Terms of use)",
								],
								[
									"Publish and distribute your content, messaging, notifications",
									"Performance of contract (Terms of use)",
								],
								[
									"Manage paid subscriptions, billing and accounting",
									"Performance of contract (Terms of sale) and legal obligation",
								],
								[
									"Secure the service, prevent fraud, moderate content",
									"Legitimate interest and legal obligation (DSA, LCEN)",
								],
								[
									"Measure audience anonymously to improve the service",
									"Legitimate interest",
								],
								[
									"Let verified scouts and clubs find a player by height, weight, sex, contract and whether they hold a licence",
									"Consent (can be withdrawn at any time)",
								],
								[
									"Record browsing sessions to fix bugs and improve usability",
									"Consent (can be withdrawn at any time)",
								],
								[
									"Answer your requests and handle your rights",
									"Legal obligation",
								],
							],
						},
					},
				],
			},
			{
				id: "public",
				title: "4. What is public",
				blocks: [
					"Your profile (name, photo, profile type, city, position, club, biography) and your posts are visible to everyone, including search engines. Your email address, exact date of birth, height, weight, sex, contract, private messages and settings are never public. You can edit or delete your content at any time.",
					"If you are a player, you can agree, in your profile, to let verified scouts and clubs filter their searches by your height, weight, sex, contract and whether you hold a licence. This option is off by default. The values and your licence number are not shown to them, but appearing in the results tells them that you match the criteria they chose. If you turn the option off, this information is removed from the search.",
				],
			},
			{
				id: "recipients",
				title: "5. Recipients and processors",
				blocks: [
					"Apart from what section 4 describes, your data is only accessible to authorised NFE staff and to our processors, who are contractually bound to confidentiality:",
					{
						list: [
							`Application and database hosting: ${n.host.name}.`,
							`Media storage: ${n.mediaHost.name}, data centre ${n.mediaHost.region}.`,
							`Audience measurement and, with your consent, session recording: ${n.analytics}.`,
							"Sign in with Google (optional): Google Ireland Limited, only if you choose this sign-in method.",
							"Payments (paid offers): our PCI-DSS certified payment provider.",
						],
					},
					"We never sell or rent your data. It may be disclosed to authorities upon lawful request.",
				],
			},
			{
				id: "transfers",
				title: "6. Transfers outside the European Union",
				blocks: [
					"Data is hosted in the European Union. Where a processor is subject to a third country (for example a US parent company), the transfer relies on an adequacy decision (EU-US Data Privacy Framework) or on the European Commission's standard contractual clauses.",
				],
			},
			{
				id: "retention",
				title: "7. Retention periods",
				blocks: [
					{
						list: [
							"Account and profile: for as long as you use the service, deleted when the account is closed.",
							"Inactive account: may be deleted after 3 years without sign-in, after prior notice.",
							"Published content: until you delete it or close your account.",
							"Technical and security logs: 12 months maximum.",
							`Session recordings (with your consent): ${n.replayRetention}.`,
							"Billing data: 10 years (article L.123-22 of the French Commercial Code).",
							"Moderation data linked to a report: 6 months after the decision, unless litigation.",
						],
					},
				],
			},
			{
				id: "rights",
				title: "8. Your rights",
				blocks: [
					"You have the right to access, rectify, erase, restrict, port and object to the processing of your data, and to set instructions for what happens to your data after your death.",
					'From "Profile › Account security", you can download a copy of your data as JSON (profile, post metadata, links to your media, comments, likes, favorites, follows and private messages). The copy is prepared in the background, stays available for 7 days through a short-lived download link tied to your session, and is then deleted; you can request one copy every 24 hours.',
					`You can delete your account directly from "Profile › Account security", or exercise your rights by email to ${n.privacyEmail}. We answer within one month. Proof of identity may be requested in case of reasonable doubt.`,
					"If you believe your rights are not respected, you may lodge a complaint with the CNIL (www.cnil.fr, 3 place de Fontenoy, 75007 Paris, France) or your local supervisory authority.",
				],
			},
			{
				id: "security",
				title: "9. Security",
				blocks: [
					"We apply appropriate technical and organisational measures: encrypted connections (HTTPS), hashed passwords, secure session cookies, restricted data access, logs stripped of sensitive data and time-limited signed media URLs. As no transmission or storage method is fully secure, we will notify you of any data breach likely to result in a high risk to your rights.",
				],
			},
			{
				id: "cookies",
				title: "10. Cookies",
				blocks: [
					"NFE only uses strictly necessary cookies and cookieless audience measurement. Details are in the cookie policy.",
				],
			},
			{
				id: "changes",
				title: "11. Changes",
				blocks: [
					"This policy may change. In case of substantial changes, you will be informed by a notification or email before they take effect.",
				],
			},
		],
	},
};
