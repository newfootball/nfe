import type { Locale } from "../messages";
import { cookies } from "./cookies";
import { legalNotice } from "./legal-notice";
import { privacy } from "./privacy";
import { salesTerms } from "./sales-terms";
import { terms } from "./terms";
import type { LegalDocument, Localized } from "./types";

export { LEGAL_UPDATED, legalEntity } from "./entity";
export { glossary, glossaryTerm, glossaryTermIds } from "./glossary";
export type { LegalBlock, LegalDocument, LegalSection } from "./types";

export const legalDocuments = {
	"/legal-notice": legalNotice,
	"/terms": terms,
	"/sales-terms": salesTerms,
	"/privacy": privacy,
	"/cookies": cookies,
} as const satisfies Record<string, Localized<LegalDocument>>;

export type LegalPath = keyof typeof legalDocuments;

/** Footer and site-map order; every path is a root route reading the locale cookie. */
export const legalLinks = {
	fr: [
		{ path: "/legal-notice", label: "Mentions légales" },
		{ path: "/terms", label: "CGU" },
		{ path: "/sales-terms", label: "CGV" },
		{ path: "/privacy", label: "Confidentialité" },
		{ path: "/cookies", label: "Cookies" },
		{ path: "/glossary", label: "Glossaire" },
		{ path: "/site-map", label: "Plan du site" },
		{ path: "/contact", label: "Contact" },
	],
	en: [
		{ path: "/legal-notice", label: "Legal notice" },
		{ path: "/terms", label: "Terms of use" },
		{ path: "/sales-terms", label: "Terms of sale" },
		{ path: "/privacy", label: "Privacy" },
		{ path: "/cookies", label: "Cookies" },
		{ path: "/glossary", label: "Glossary" },
		{ path: "/site-map", label: "Site map" },
		{ path: "/contact", label: "Contact" },
	],
} as const satisfies Record<Locale, readonly { path: string; label: string }[]>;

export const legalUi = {
	fr: {
		updated: "Dernière mise à jour",
		toc: "Sommaire",
		legal: "Informations légales",
		home: "Accueil",
	},
	en: {
		updated: "Last updated",
		toc: "Contents",
		legal: "Legal information",
		home: "Home",
	},
} as const;
