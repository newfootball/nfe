import type { Locale } from "../messages";
import { sellsOffers } from "./entity";

const allLegalLinks = {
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

/** Footer and site-map order; every path is served under /fr and /en. Terms of sale only once offers are sold. */
export const legalLinks: Record<
	Locale,
	readonly { path: string; label: string }[]
> = {
	fr: allLegalLinks.fr.filter(
		(link) => sellsOffers() || link.path !== "/sales-terms",
	),
	en: allLegalLinks.en.filter(
		(link) => sellsOffers() || link.path !== "/sales-terms",
	),
};
