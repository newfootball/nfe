import { type LegalPath, legalDocuments } from "../../lib/legal";
import type { Locale } from "../../lib/messages";
import { getPublicPageContext } from "../../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../../lib/seo";
import { LegalDocumentPage } from "./legal-document";

/** Shared options for the root-level legal routes; the locale comes from the reader. */
export function legalRouteOptions(path: LegalPath) {
	return {
		loader: () => getPublicPageContext(),
		head: ({
			loaderData,
		}: {
			loaderData?: { locale: Locale; origin: string };
		}) => {
			if (!loaderData) return {};
			const { locale, origin } = loaderData;
			const doc = legalDocuments[path][locale];
			return publicHead(origin, path, locale, doc.title, doc.description, {
				jsonLd: [
					breadcrumbJsonLd(origin, [
						{ name: "NFE", path: `/${locale}` },
						{ name: doc.title, path },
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
