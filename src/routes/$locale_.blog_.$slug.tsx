import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { ArticleBody } from "../components/blog/article-body";
import { ArticleMeta, blogDate } from "../components/blog/article-links";
import {
	PublicPageLayout,
	PublicPageSection,
	publicPageLinkClass,
} from "../components/public-pages/layout";
import { getBlogArticle } from "../lib/blog";
import { headingAnchors, inlineText } from "../lib/blog-blocks";
import { articleAlternates } from "../lib/blog-contract";
import { blogMessages } from "../lib/blog-messages";
import { glossaryTerm } from "../lib/legal";
import { intlLocales, otherLocale } from "../lib/messages";
import { localePath } from "../lib/public-locale";
import { loadLocalePage } from "../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../lib/seo";

const SLUG = /^[a-z0-9-]{1,120}$/;

export const Route = createFileRoute("/$locale_/blog_/$slug")({
	loader: async ({ params }) => {
		const context = await loadLocalePage({ params });
		const { locale } = context;
		const { slug } = params;
		if (!SLUG.test(slug)) throw notFound();
		const article = await getBlogArticle({ data: { locale, slug } });
		if (article) return { ...context, article };
		// The language switch keeps the slug: lead to the translation, else to the blog.
		const twin = await getBlogArticle({
			data: { locale: otherLocale(locale), slug },
		});
		if (!twin) throw notFound();
		const version = twin.versions[locale];
		throw redirect({
			href: localePath(locale, version ? `/blog/${version}` : "/blog"),
			statusCode: 302,
		});
	},
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin, article } = loaderData;
		const path = localePath(locale, `/blog/${article.slug}`);
		const url = new URL(path, origin).href;
		const { cover } = article;
		return publicHead(
			origin,
			path,
			locale,
			article.metaTitle,
			article.description,
			{
				type: "article",
				alternates: articleAlternates(article.versions),
				...(cover
					? {
							image: { ...cover, alt: cover.alt || article.title, large: true },
						}
					: {}),
				jsonLd: [
					{
						"@context": "https://schema.org",
						"@type": "BlogPosting",
						"@id": url,
						mainEntityOfPage: url,
						headline: article.title,
						description: article.description,
						inLanguage: intlLocales[locale],
						datePublished: article.publishedAt,
						dateModified: article.updatedAt,
						author: { "@id": `${origin}/#organization` },
						publisher: { "@id": `${origin}/#organization` },
						...(cover ? { image: new URL(cover.url, origin).href } : {}),
					},
					breadcrumbJsonLd(origin, [
						{ name: "NFE", path: `/${locale}` },
						{
							name: blogMessages[locale].title,
							path: localePath(locale, "/blog"),
						},
						{ name: article.title, path },
					]),
				],
			},
		);
	},
	component: Page,
});

function Page() {
	const { locale, article } = Route.useLoaderData();
	const t = blogMessages[locale];
	const anchors = headingAnchors(article.blocks);
	const outline = article.blocks.flatMap((block, i) =>
		block.type === "heading" && block.level === 2
			? [{ id: anchors[i], text: inlineText(block.children) }]
			: [],
	);
	const terms = article.terms.flatMap(
		(id) => glossaryTerm(locale, id)?.entry ?? [],
	);
	const updated = blogDate(locale, article.updatedAt);
	return (
		<main>
			<PublicPageLayout
				locale={locale}
				title={article.title}
				intro={
					<p className="text-base">
						<ArticleMeta locale={locale} article={article} />
						{updated !== blogDate(locale, article.publishedAt) &&
							` · ${t.updated} ${updated}`}
					</p>
				}
			>
				{article.cover && (
					<img
						src={article.cover.url}
						alt={article.cover.alt}
						width={article.cover.width}
						height={article.cover.height}
						fetchPriority="high"
						className="h-auto w-full rounded-lg"
					/>
				)}
				{outline.length > 2 && (
					<nav aria-label={t.toc} className="space-y-2 text-sm">
						<p className="font-semibold">{t.toc}</p>
						<ol className="space-y-1">
							{outline.map((item) => (
								<li key={item.id}>
									<a href={`#${item.id}`} className={publicPageLinkClass}>
										{item.text}
									</a>
								</li>
							))}
						</ol>
					</nav>
				)}
				<ArticleBody blocks={article.blocks} />
				{terms.length > 0 && (
					<PublicPageSection title={t.glossary}>
						<dl className="space-y-4">
							{terms.map((entry) => (
								<div key={entry.id}>
									<dt className="font-semibold">
										<a
											href={localePath(locale, `/glossary/${entry.id}`)}
											className={publicPageLinkClass}
										>
											{entry.term}
										</a>
									</dt>
									<dd className="mt-1 text-muted-foreground">
										{entry.definition}
									</dd>
								</div>
							))}
						</dl>
					</PublicPageSection>
				)}
				<p>
					<a href={localePath(locale, "/blog")} className={publicPageLinkClass}>
						{t.back}
					</a>
				</p>
			</PublicPageLayout>
		</main>
	);
}
