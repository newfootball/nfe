/**
 * Single source of the publisher identity shown in every legal document.
 * Replace each "[À COMPLÉTER …]" value before production launch.
 */
export const LEGAL_UPDATED = "2026-11-16";

export const legalEntity = {
	brand: "NFE — Next Football Experience",
	site: "https://nfe-foot.com",
	companyName: "[À COMPLÉTER : raison sociale ou nom de l'éditeur]",
	legalForm: "[À COMPLÉTER : forme juridique, ex. SAS, association loi 1901]",
	shareCapital: "[À COMPLÉTER : capital social]",
	registration: "[À COMPLÉTER : RCS / RNA et numéro SIREN]",
	vatNumber: "[À COMPLÉTER : n° TVA intracommunautaire]",
	address: "[À COMPLÉTER : adresse du siège social]",
	publicationDirector: "[À COMPLÉTER : nom du directeur de la publication]",
	email: "contact@nfe-foot.com",
	privacyEmail: "contact@nfe-foot.com",
	host: {
		name: "[À COMPLÉTER : hébergeur du serveur applicatif]",
		address: "[À COMPLÉTER : adresse de l'hébergeur]",
		contact: "[À COMPLÉTER : téléphone ou site de l'hébergeur]",
	},
	mediaHost: {
		name: "Backblaze, Inc.",
		address: "201 Baldwin Ave, San Mateo, CA 94401, USA",
		region: "eu-central (Amsterdam, Pays-Bas)",
	},
	analytics: "Umami (instance auto-hébergée, sans cookie)",
	replayRetention: "[À COMPLÉTER : durée de conservation des enregistrements]",
	mediator: "[À COMPLÉTER : médiateur de la consommation et site web]",
} as const;
