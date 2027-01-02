import { cookies } from "./cookies";
import { legalNotice } from "./legal-notice";
import { privacy } from "./privacy";
import { salesTerms } from "./sales-terms";
import { terms } from "./terms";
import type { LegalDocument, Localized } from "./types";

export { LEGAL_UPDATED } from "./entity";
export {
	glossary,
	glossaryTerm,
	glossaryTermIds,
} from "./glossary";
export { glossaryMentions } from "./glossary-mentions";
export { legalLinks } from "./links";
export type { LegalBlock, LegalDocument } from "./types";

export const legalDocuments = {
	"/legal-notice": legalNotice,
	"/terms": terms,
	"/sales-terms": salesTerms,
	"/privacy": privacy,
	"/cookies": cookies,
} as const satisfies Record<string, Localized<LegalDocument>>;

export type LegalPath = keyof typeof legalDocuments;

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
