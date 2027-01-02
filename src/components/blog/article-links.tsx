import type { BlogSummary } from "../../lib/blog-contract";
import { blogMessages } from "../../lib/blog-messages";
import { intlLocales, type Locale } from "../../lib/messages";
import { localePath } from "../../lib/public-locale";
import { publicPageLinkClass } from "../public-pages/layout";

/** Fixed zone: the server and the browser must print the same day. */
export function blogDate(locale: Locale, iso: string) {
	return new Intl.DateTimeFormat(intlLocales[locale], {
		dateStyle: "long",
		timeZone: "Europe/Paris",
	}).format(new Date(iso));
}

export function ArticleMeta({
	locale,
	article,
}: {
	locale: Locale;
	article: BlogSummary;
}) {
	return (
		<>
			<time dateTime={article.publishedAt}>
				{blogDate(locale, article.publishedAt)}
			</time>
			{" · "}
			{article.readingMinutes} {blogMessages[locale].minutes}
		</>
	);
}

export function ArticleLinks({
	locale,
	articles,
}: {
	locale: Locale;
	articles: readonly BlogSummary[];
}) {
	return (
		<ul className="space-y-2">
			{articles.map((article) => (
				<li key={article.slug}>
					<a
						href={localePath(locale, `/blog/${article.slug}`)}
						className={publicPageLinkClass}
					>
						{article.title}
					</a>
				</li>
			))}
		</ul>
	);
}
