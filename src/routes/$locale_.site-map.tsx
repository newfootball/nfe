import { createFileRoute } from "@tanstack/react-router";
import {
	PublicPageLayout,
	PublicPageSection,
	publicPageLinkClass,
} from "../components/public-pages/layout";
import {
	DIRECTORY_CITIES,
	DIRECTORY_POSITIONS,
	DIRECTORY_TYPES,
	directoryLabels,
	directoryTitle,
} from "../lib/directory-catalog";
import { glossary, legalLinks } from "../lib/legal";
import type { Locale } from "../lib/messages";
import { localePath } from "../lib/public-locale";
import { loadLocalePage } from "../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../lib/seo";

const copy = {
	fr: {
		title: "Plan du site",
		description:
			"Toutes les pages publiques de NFE : accueil, annuaires de joueurs, entraîneurs, recruteurs et clubs, informations légales et glossaire du football.",
		main: "Pages principales",
		home: "Accueil",
		explore: "Explorer les vidéos",
		about: "À propos",
		directories: "Annuaires",
		positions: "Joueurs par poste",
		cities: "Joueurs par ville",
		legal: "Informations légales et aide",
		language: "English version",
	},
	en: {
		title: "Site map",
		description:
			"Every public NFE page: home, player, coach, recruiter and club directories, legal information and football glossary.",
		main: "Main pages",
		home: "Home",
		explore: "Explore videos",
		about: "About us",
		directories: "Directories",
		positions: "Players by position",
		cities: "Players by city",
		legal: "Legal information and help",
		language: "Version française",
	},
} as const satisfies Record<Locale, Record<string, string>>;

export const Route = createFileRoute("/$locale_/site-map")({
	loader: loadLocalePage,
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin } = loaderData;
		const t = copy[locale];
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
	const t = copy[locale];
	const other = locale === "fr" ? "en" : "fr";
	const groups = [
		{
			title: t.main,
			links: [
				{ href: `/${locale}`, label: t.home },
				{ href: `/${locale}/explore`, label: t.explore },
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
