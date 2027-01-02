import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { ArticleLinks } from "../components/blog/article-links";
import {
	PublicPageLayout,
	PublicPageSection,
	publicPageLinkClass,
} from "../components/public-pages/layout";
import { getBlogForTerm } from "../lib/blog";
import { blogMessages } from "../lib/blog-messages";
import { glossary, glossaryTerm } from "../lib/legal";
import { intlLocales } from "../lib/messages";
import { localePath, routeLocale } from "../lib/public-locale";
import { glossaryMessages } from "../lib/public-messages";
import { loadLocalePage } from "../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../lib/seo";

export const Route = createFileRoute("/$locale_/glossary_/$term")({
	beforeLoad: ({ params }) => {
		const locale = routeLocale(params.locale);
		const term = glossaryTerm(locale, params.term);
		if (!term) throw notFound();
		// A term id from the other language has one canonical URL per locale.
		if (term.entry.id !== params.term)
			throw redirect({
				href: localePath(locale, `/glossary/${term.entry.id}`),
				statusCode: 301,
			});
	},
	loader: async ({ params }) => {
		const context = await loadLocalePage({ params });
		const term = glossaryTerm(context.locale, params.term);
		if (!term) throw notFound();
		const articles = await getBlogForTerm({
			data: { locale: context.locale, term: term.entry.id },
		});
		return { ...context, term, articles };
	},
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin, term } = loaderData;
		const g = glossary[locale];
		const path = localePath(locale, `/glossary/${term.entry.id}`);
		const setPath = localePath(locale, "/glossary");
		const setUrl = new URL(setPath, origin).href;
		const fr = glossaryTerm("fr", term.entry.id)?.entry.id ?? term.entry.id;
		const en = glossaryTerm("en", term.entry.id)?.entry.id ?? term.entry.id;
		return publicHead(
			origin,
			path,
			locale,
			`${term.entry.term} — ${g.title}`,
			term.entry.definition,
			{
				alternates: {
					fr: `/fr/glossary/${fr}`,
					en: `/en/glossary/${en}`,
					default: `/glossary/${fr}`,
				},
				jsonLd: [
					{
						"@context": "https://schema.org",
						"@type": "DefinedTerm",
						"@id": new URL(path, origin).href,
						name: term.entry.term,
						description: term.entry.definition,
						inLanguage: intlLocales[locale],
						inDefinedTermSet: setUrl,
					},
					breadcrumbJsonLd(origin, [
						{ name: "NFE", path: `/${locale}` },
						{ name: g.title, path: setPath },
						{ name: term.entry.term, path },
					]),
				],
			},
		);
	},
	component: Page,
});

function Page() {
	const { locale, term, articles } = Route.useLoaderData();
	const t = glossaryMessages[locale];
	return (
		<main>
			<PublicPageLayout
				locale={locale}
				title={term.entry.term}
				intro={
					<p>
						<a
							href={localePath(locale, "/glossary")}
							className={publicPageLinkClass}
						>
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
						<a
							href={localePath(locale, term.entry.href)}
							className={publicPageLinkClass}
						>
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
										href={localePath(locale, `/glossary/${entry.id}`)}
										className={publicPageLinkClass}
									>
										{entry.term}
									</a>
								</li>
							))}
						</ul>
					</PublicPageSection>
				)}
				{articles.length > 0 && (
					<PublicPageSection title={blogMessages[locale].related}>
						<ArticleLinks locale={locale} articles={articles} />
					</PublicPageSection>
				)}
				<p>
					<a
						href={localePath(locale, "/glossary")}
						className={publicPageLinkClass}
					>
						{t.back}
					</a>
				</p>
			</PublicPageLayout>
		</main>
	);
}
