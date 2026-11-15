import type { Locale } from "../messages";

export type LegalBlock =
	| string
	| { list: readonly string[] }
	| {
			table: { head: readonly string[]; rows: readonly (readonly string[])[] };
	  };

export type LegalSection = {
	id: string;
	title: string;
	blocks: readonly LegalBlock[];
};

export type LegalDocument = {
	title: string;
	description: string;
	intro?: string;
	sections: readonly LegalSection[];
};

export type Localized<T> = Record<Locale, T>;
