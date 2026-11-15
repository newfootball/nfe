import { legalEntity as e } from "./entity";
import type { LegalDocument, Localized } from "./types";

export const cookies: Localized<LegalDocument> = {
	fr: {
		title: "Politique cookies",
		description:
			"Cookies et traceurs utilisés par NFE : uniquement des cookies strictement nécessaires et une mesure d'audience sans cookie, exemptée de consentement.",
		intro:
			"Un cookie est un petit fichier déposé sur votre appareil lors de la visite d'un site. Conformément à l'article 82 de la loi Informatique et Libertés et aux recommandations de la CNIL, cette page liste les traceurs utilisés par NFE.",
		sections: [
			{
				id: "principe",
				title: "1. Notre approche",
				blocks: [
					"NFE n'utilise aucun cookie publicitaire, de profilage ou de réseau social. Les cookies déposés sont strictement nécessaires au fonctionnement du Service et exemptés de consentement. Seul l'enregistrement des sessions, décrit ci-dessous, dépend de votre accord : c'est l'objet du bandeau affiché lors de votre première visite.",
				],
			},
			{
				id: "liste",
				title: "2. Cookies strictement nécessaires",
				blocks: [
					{
						table: {
							head: ["Nom", "Finalité", "Durée"],
							rows: [
								[
									"__Host-nfe-* (session)",
									"Maintenir votre session connectée de façon sécurisée",
									"Durée de la session",
								],
								[
									"__Host-nfe-* (oidc, challenge)",
									"Sécuriser la connexion avec Google et la récupération de compte",
									"5 minutes à 1 heure",
								],
								["NEXT_LOCALE", "Mémoriser la langue choisie", "12 mois"],
								[
									"seen_splash",
									"Ne plus afficher l'écran d'accueil après la première visite",
									"12 mois",
								],
							],
						},
					},
					"Le thème clair ou sombre est mémorisé dans le stockage local de votre navigateur (clé « theme »), sans transmission à nos serveurs.",
				],
			},
			{
				id: "audience",
				title: "3. Mesure d'audience sans cookie",
				blocks: [
					`Nous mesurons la fréquentation avec ${e.analytics}. Cet outil ne dépose aucun cookie, ne suit pas les visiteurs d'un site à l'autre, n'utilise pas l'adresse IP complète et ne produit que des statistiques agrégées et anonymes (pages vues, provenance, type d'appareil, pays). Les données ne sont ni recoupées avec d'autres traitements ni transmises à des tiers. Cette mesure est strictement limitée au fonctionnement du site et exemptée de consentement selon la CNIL.`,
				],
			},
			{
				id: "enregistrement",
				title: "4. Enregistrement des sessions (avec votre accord)",
				blocks: [
					`Si vous l'acceptez, nous enregistrons votre navigation (clics, défilement, mouvements, pages consultées) avec l'outil d'enregistrement de sessions d'${e.analytics}. Ces enregistrements servent uniquement à repérer les bugs et à améliorer l'ergonomie ; ils ne sont ni vendus ni utilisés à des fins publicitaires. Durée de conservation : ${e.replayRetention}.`,
					"Votre choix (accepté ou refusé) est mémorisé 6 mois dans le stockage local de votre navigateur (clé « nfe-replay-consent »), puis vous est redemandé. Refuser est aussi simple qu'accepter et n'a aucune conséquence sur l'accès au Service.",
					"Vous pouvez retirer ou modifier votre consentement à tout moment via le lien « Préférences cookies » en bas de page.",
				],
			},
			{
				id: "tiers",
				title: "5. Contenus tiers",
				blocks: [
					"Si vous utilisez la connexion avec Google, vous êtes redirigé vers Google, qui applique sa propre politique de cookies. Hors enregistrement des sessions accepté, aucun contenu tiers n'est chargé sur NFE sans action de votre part.",
				],
			},
			{
				id: "parametrer",
				title: "6. Paramétrer votre navigateur",
				blocks: [
					"Vous pouvez supprimer ou bloquer les cookies depuis les réglages de votre navigateur. Le blocage des cookies strictement nécessaires empêche toutefois la connexion à votre compte.",
				],
			},
			{
				id: "contact",
				title: "7. Contact",
				blocks: [`Pour toute question : ${e.privacyEmail}.`],
			},
		],
	},
	en: {
		title: "Cookie policy",
		description:
			"Cookies and trackers used by NFE: only strictly necessary cookies and cookieless audience measurement, exempt from consent.",
		intro:
			"A cookie is a small file stored on your device when you visit a website. In accordance with article 82 of the French Data Protection Act and CNIL guidelines, this page lists the trackers used by NFE.",
		sections: [
			{
				id: "approach",
				title: "1. Our approach",
				blocks: [
					"NFE uses no advertising, profiling or social media cookies. The cookies set are strictly necessary for the Service to work and exempt from consent. Only session recording, described below, depends on your consent: that is what the banner shown on your first visit is for.",
				],
			},
			{
				id: "list",
				title: "2. Strictly necessary cookies",
				blocks: [
					{
						table: {
							head: ["Name", "Purpose", "Duration"],
							rows: [
								[
									"__Host-nfe-* (session)",
									"Keep you securely signed in",
									"Session lifetime",
								],
								[
									"__Host-nfe-* (oidc, challenge)",
									"Secure Google sign-in and account recovery",
									"5 minutes to 1 hour",
								],
								["NEXT_LOCALE", "Remember your language", "12 months"],
								[
									"seen_splash",
									"Skip the welcome screen after your first visit",
									"12 months",
								],
							],
						},
					},
					'Your light or dark theme is stored in your browser\'s local storage (key "theme") and never sent to our servers.',
				],
			},
			{
				id: "analytics",
				title: "3. Cookieless audience measurement",
				blocks: [
					`We measure traffic with ${e.analytics}. It sets no cookie, does not track visitors across sites, does not use full IP addresses and only produces aggregated, anonymous statistics (page views, referrer, device type, country). The data is neither combined with other processing nor shared with third parties. Under CNIL guidance, this measurement is strictly limited to running the site and exempt from consent.`,
				],
			},
			{
				id: "session-recording",
				title: "4. Session recording (with your consent)",
				blocks: [
					`If you accept, we record your browsing (clicks, scrolling, movements, pages viewed) with the session recording tool of ${e.analytics}. Recordings are only used to find bugs and improve usability; they are never sold or used for advertising. Retention period: ${e.replayRetention}.`,
					'Your choice (accepted or refused) is stored for 6 months in your browser\'s local storage (key "nfe-replay-consent"), then asked again. Refusing is as easy as accepting and has no effect on your access to the Service.',
					'You can withdraw or change your consent at any time using the "Cookie preferences" link at the bottom of the page.',
				],
			},
			{
				id: "third-parties",
				title: "5. Third-party content",
				blocks: [
					"If you use Sign in with Google, you are redirected to Google, which applies its own cookie policy. Apart from accepted session recording, no third-party content is loaded on NFE without your action.",
				],
			},
			{
				id: "settings",
				title: "6. Browser settings",
				blocks: [
					"You can delete or block cookies from your browser settings. Blocking strictly necessary cookies will however prevent you from signing in.",
				],
			},
			{
				id: "contact",
				title: "7. Contact",
				blocks: [`For any question: ${e.privacyEmail}.`],
			},
		],
	},
};
