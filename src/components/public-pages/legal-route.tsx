import { type LegalPath, legalDocuments } from "../../lib/legal";
import type { Locale } from "../../lib/messages";
import { localePath } from "../../lib/public-locale";
import { loadLocalePage } from "../../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../../lib/seo";
import { LegalDocumentPage } from "./legal-document";

/** Shared options for the localized legal routes; the locale comes from the URL. */
export function legalRouteOptions(path: LegalPath) {
	return {
		loader: loadLocalePage,
		head: ({
			loaderData,
		}: {
			loaderData?: { locale: Locale; origin: string };
		}) => {
			if (!loaderData) return {};
			const { locale, origin } = loaderData;
			const doc = legalDocuments[path][locale];
			const url = localePath(locale, path);
			return publicHead(origin, url, locale, doc.title, doc.description, {
				jsonLd: [
					breadcrumbJsonLd(origin, [
						{ name: "NFE", path: `/${locale}` },
						{ name: doc.title, path: url },
					]),
				],
			});
		},
	};
}

export function LegalRoutePage({
	path,
	locale,
}: {
	path: LegalPath;
	locale: Locale;
}) {
	return (
		<main>
			<LegalDocumentPage locale={locale} doc={legalDocuments[path][locale]} />
		</main>
	);
}
