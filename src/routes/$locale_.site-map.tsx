import { createFileRoute } from "@tanstack/react-router";
import {
	PublicPageLayout,
	PublicPageSection,
	publicPageLinkClass,
} from "../components/public-pages/layout";
import { blogMessages } from "../lib/blog-messages";
import {
	DIRECTORY_CITIES,
	DIRECTORY_POSITIONS,
	DIRECTORY_TYPES,
	directoryLabels,
	directoryTitle,
} from "../lib/directory-catalog";
import { glossary, legalLinks } from "../lib/legal";
import { otherLocale } from "../lib/messages";
import { localePath } from "../lib/public-locale";
import { siteMapMessages } from "../lib/public-messages";
import { loadLocalePage } from "../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../lib/seo";

export const Route = createFileRoute("/$locale_/site-map")({
	loader: loadLocalePage,
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin } = loaderData;
		const t = siteMapMessages[locale];
		const path = localePath(locale, "/site-map");
		return publicHead(origin, path, locale, t.title, t.description, {
			jsonLd: [
				breadcrumbJsonLd(origin, [
					{ name: "NFE", path: `/${locale}` },
					{ name: t.title, path },
				]),
			],
		});
	},
	component: Page,
});

function Page() {
	const { locale } = Route.useLoaderData();
	const t = siteMapMessages[locale];
	const other = otherLocale(locale);
	const groups = [
		{
			title: t.main,
			links: [
				{ href: `/${locale}`, label: t.home },
				{ href: `/${locale}/explore`, label: t.explore },
				{
					href: localePath(locale, "/blog"),
					label: blogMessages[locale].title,
				},
				{ href: localePath(locale, "/about-us"), label: t.about },
				{ href: localePath(other, "/site-map"), label: t.language },
			],
		},
		{
			title: t.directories,
			links: DIRECTORY_TYPES.map((type) => ({
				href: localePath(locale, `/${type}`),
				label: directoryLabels[locale][type],
			})),
		},
		{
			title: t.positions,
			links: DIRECTORY_POSITIONS.map((position) => ({
				href: localePath(locale, `/players/${position}`),
				label: directoryTitle(locale, { type: "players", position, page: 1 }),
			})),
		},
		{
			title: t.cities,
			links: DIRECTORY_CITIES.map((city) => ({
				href: localePath(locale, `/players/city/${city}`),
				label: directoryTitle(locale, { type: "players", city, page: 1 }),
			})),
		},
		{
			title: t.legal,
			links: legalLinks[locale]
				.filter((link) => link.path !== "/site-map")
				.map((link) => ({
					href: localePath(locale, link.path),
					label: link.label,
				})),
		},
		{
			title: glossary[locale].title,
			links: glossary[locale].groups.flatMap((group) =>
				group.entries.map((entry) => ({
					href: localePath(locale, `/glossary/${entry.id}`),
					label: entry.term,
				})),
			),
		},
	];
	return (
		<main>
			<PublicPageLayout locale={locale} title={t.title}>
				{groups.map((group) => (
					<PublicPageSection key={group.title} title={group.title}>
						<ul className="grid gap-2 sm:grid-cols-2">
							{group.links.map((link) => (
								<li key={link.href}>
									<a href={link.href} className={publicPageLinkClass}>
										{link.label}
									</a>
								</li>
							))}
						</ul>
					</PublicPageSection>
				))}
			</PublicPageLayout>
		</main>
	);
}
