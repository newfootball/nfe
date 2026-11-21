import type { Locale } from "../messages";

export const LEGAL_UPDATED = "2026-11-16";

type Pending = string | null;

type LegalEntityConfig = {
	brand: string;
	site: string;
	email: string;
	privacyEmail: string;
	companyName: Pending;
	legalForm: Pending;
	shareCapital: Pending;
	registration: Pending;
	vatNumber: Pending;
	address: Pending;
	publicationDirector: Pending;
	host: { name: Pending; address: Pending; contact: Pending };
	mediaHost: { name: string; address: string; region: string };
	analytics: string;
	replayRetention: Pending;
	mediator: Pending;
	offerName: Pending;
};

/**
 * Single source of the publisher identity shown in every legal document.
 * `null` marks a value the owner has not supplied yet; never put a template placeholder here.
 */
export const legalEntityConfig: LegalEntityConfig = {
	brand: "NFE — Next Football Experience",
	site: "https://nfe-foot.com",
	email: "contact@nfe-foot.com",
	privacyEmail: "contact@nfe-foot.com",
	companyName: null,
	legalForm: null,
	shareCapital: null,
	registration: null,
	vatNumber: null,
	address: null,
	publicationDirector: null,
	host: { name: null, address: null, contact: null },
	mediaHost: {
		name: "Backblaze, Inc.",
		address: "201 Baldwin Ave, San Mateo, CA 94401, USA",
		region: "eu-central (Amsterdam, Pays-Bas)",
	},
	analytics: "Umami (instance auto-hébergée, sans cookie)",
	replayRetention: null,
	mediator: null,
	offerName: null,
};

export function missingLegalFields(
	config: LegalEntityConfig = legalEntityConfig,
): string[] {
	const missing: string[] = [];
	const walk = (value: object, path: string) => {
		for (const [key, field] of Object.entries(value)) {
			const name = path ? `${path}.${key}` : key;
			if (field === null) missing.push(name);
			else if (typeof field === "object") walk(field, name);
		}
	};
	walk(config, "");
	return missing;
}

const pendingText: Record<Locale, string> = {
	fr: "information en cours de publication",
	en: "information pending publication",
};

function resolveEntity(locale: Locale) {
	const c = legalEntityConfig;
	const v = (value: Pending) => value ?? pendingText[locale];
	return {
		...c,
		companyName: v(c.companyName),
		legalForm: v(c.legalForm),
		shareCapital: v(c.shareCapital),
		registration: v(c.registration),
		vatNumber: v(c.vatNumber),
		address: v(c.address),
		publicationDirector: v(c.publicationDirector),
		host: {
			name: v(c.host.name),
			address: v(c.host.address),
			contact: v(c.host.contact),
		},
		replayRetention: v(c.replayRetention),
		mediator: v(c.mediator),
		offerName: v(c.offerName),
	};
}

export const legalEntity: Record<Locale, ReturnType<typeof resolveEntity>> = {
	fr: resolveEntity("fr"),
	en: resolveEntity("en"),
};
