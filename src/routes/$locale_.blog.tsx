import { createFileRoute, notFound } from "@tanstack/react-router";
import { ArticleMeta } from "../components/blog/article-links";
import {
	PublicPageLayout,
	publicPageLinkClass,
} from "../components/public-pages/layout";
import { getBlogPage } from "../lib/blog";
import { blogPageSearch } from "../lib/blog-contract";
import { blogMessages } from "../lib/blog-messages";
import { glossary } from "../lib/legal";
import { intlLocales, type Locale } from "../lib/messages";
import { localePath } from "../lib/public-locale";
import { loadLocalePage } from "../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../lib/seo";

const pagePath = (locale: Locale, page: number) =>
	localePath(locale, page > 1 ? `/blog?page=${page}` : "/blog");

export const Route = createFileRoute("/$locale_/blog")({
	validateSearch: blogPageSearch,
	loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
	loader: async ({ params, deps }) => {
		const context = await loadLocalePage({ params });
		const blog = await getBlogPage({
			data: { locale: context.locale, page: deps.page },
		});
		if (blog.page > blog.pages) throw notFound();
		return { ...context, blog };
	},
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin, blog } = loaderData;
		const t = blogMessages[locale];
		const path = pagePath(locale, blog.page);
		const title = blog.page > 1 ? `${t.title} (${blog.page})` : t.title;
		return publicHead(origin, path, locale, title, t.description, {
			index: blog.articles.length > 0,
			// Each language has its own number of pages.
			...(blog.page > 1 ? { alternates: null } : {}),
			jsonLd: [
				{
					"@context": "https://schema.org",
					"@type": "Blog",
					"@id": new URL(localePath(locale, "/blog"), origin).href,
					name: t.title,
					description: t.description,
					inLanguage: intlLocales[locale],
					publisher: { "@id": `${origin}/#organization` },
					blogPost: blog.articles.map((article) => ({
						"@type": "BlogPosting",
						headline: article.title,
						datePublished: article.publishedAt,
						url: new URL(localePath(locale, `/blog/${article.slug}`), origin)
							.href,
					})),
				},
				breadcrumbJsonLd(origin, [
					{ name: "NFE", path: `/${locale}` },
					{ name: t.title, path: localePath(locale, "/blog") },
				]),
			],
		});
	},
	component: Page,
});

function Page() {
	const { locale, blog } = Route.useLoaderData();
	const t = blogMessages[locale];
	return (
		<main>
			<PublicPageLayout
				locale={locale}
				title={t.title}
				intro={<p>{t.intro}</p>}
				wide
			>
				{blog.articles.length === 0 ? (
					<p>{t.empty}</p>
				) : (
					<ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
						{blog.articles.map((article) => (
							<li key={article.slug} className="space-y-3">
								{article.cover && (
									<img
										src={article.cover.url}
										alt=""
										width={article.cover.width}
										height={article.cover.height}
										loading="lazy"
										decoding="async"
										className="object-cover aspect-video w-full rounded-lg"
									/>
								)}
								<h2 className="font-oswald text-xl font-semibold leading-snug">
									<a
										href={localePath(locale, `/blog/${article.slug}`)}
										className={publicPageLinkClass}
									>
										{article.title}
									</a>
								</h2>
								<p className="text-sm text-muted-foreground">
									<ArticleMeta locale={locale} article={article} />
								</p>
								<p className="text-muted-foreground">{article.description}</p>
							</li>
						))}
					</ul>
				)}
				{blog.pages > 1 && (
					<nav aria-label={t.pagination} className="flex flex-wrap gap-6">
						{blog.page > 1 && (
							<a
								href={pagePath(locale, blog.page - 1)}
								rel="prev"
								className={publicPageLinkClass}
							>
								{t.newer}
							</a>
						)}
						{blog.page < blog.pages && (
							<a
								href={pagePath(locale, blog.page + 1)}
								rel="next"
								className={publicPageLinkClass}
							>
								{t.older}
							</a>
						)}
					</nav>
				)}
				<p>
					{t.glossaryLead}{" "}
					<a
						href={localePath(locale, "/glossary")}
						className={publicPageLinkClass}
					>
						{glossary[locale].title}
					</a>
				</p>
			</PublicPageLayout>
		</main>
	);
}
