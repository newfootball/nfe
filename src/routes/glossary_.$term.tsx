import { createFileRoute, notFound } from "@tanstack/react-router";
import {
	PublicPageLayout,
	PublicPageSection,
	publicPageLinkClass,
} from "../components/public-pages/layout";
import { glossary, glossaryTerm } from "../lib/legal";
import { getPublicPageContext } from "../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../lib/seo";

const ui = {
	fr: {
		profiles: "Voir les profils",
		related: "Termes associés",
		back: "Retour au glossaire",
	},
	en: {
		profiles: "See profiles",
		related: "Related terms",
		back: "Back to the glossary",
	},
} as const;

export const Route = createFileRoute("/glossary_/$term")({
	loader: async ({ params }) => {
		const context = await getPublicPageContext();
		const term = glossaryTerm(context.locale, params.term);
		if (!term) throw notFound();
		return { ...context, term };
	},
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin, term } = loaderData;
		const g = glossary[locale];
		const path = `/glossary/${term.entry.id}`;
		const setUrl = new URL("/glossary", origin).href;
		return publicHead(
			origin,
			path,
			locale,
			`${term.entry.term} — ${g.title}`,
			term.entry.definition,
			{
				jsonLd: [
					{
						"@context": "https://schema.org",
						"@type": "DefinedTerm",
						"@id": new URL(path, origin).href,
						name: term.entry.term,
						description: term.entry.definition,
						inLanguage: locale === "fr" ? "fr-FR" : "en-GB",
						inDefinedTermSet: setUrl,
					},
					breadcrumbJsonLd(origin, [
						{ name: "NFE", path: `/${locale}` },
						{ name: g.title, path: "/glossary" },
						{ name: term.entry.term, path },
					]),
				],
			},
		);
	},
	component: Page,
});

function Page() {
	const { locale, term } = Route.useLoaderData();
	const t = ui[locale];
	return (
		<main>
			<PublicPageLayout
				locale={locale}
				title={term.entry.term}
				intro={
					<p>
						<a href="/glossary" className={publicPageLinkClass}>
							{glossary[locale].title}
						</a>
						{" · "}
						{term.group}
					</p>
				}
			>
				<p className="text-lg">{term.entry.definition}</p>
				{term.entry.href && (
					<p>
						<a href={term.entry.href} className={publicPageLinkClass}>
							{t.profiles}
						</a>
					</p>
				)}
				{term.related.length > 0 && (
					<PublicPageSection title={t.related}>
						<ul className="space-y-2">
							{term.related.map((entry) => (
								<li key={entry.id}>
									<a
										href={`/glossary/${entry.id}`}
										className={publicPageLinkClass}
									>
										{entry.term}
									</a>
								</li>
							))}
						</ul>
					</PublicPageSection>
				)}
				<p>
					<a href="/glossary" className={publicPageLinkClass}>
						{t.back}
					</a>
				</p>
			</PublicPageLayout>
		</main>
	);
}
