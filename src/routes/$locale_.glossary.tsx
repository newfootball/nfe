import { createFileRoute } from "@tanstack/react-router";
import {
	PublicPageLayout,
	PublicPageSection,
	publicPageLinkClass,
} from "../components/public-pages/layout";
import { blogMessages } from "../lib/blog-messages";
import { glossary } from "../lib/legal";
import { intlLocales } from "../lib/messages";
import { localePath } from "../lib/public-locale";
import { glossaryMessages } from "../lib/public-messages";
import { loadLocalePage } from "../lib/public-pages";
import { breadcrumbJsonLd, publicHead } from "../lib/seo";
export const Route = createFileRoute("/$locale_/glossary")({
	loader: loadLocalePage,
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin } = loaderData;
		const g = glossary[locale];
		const path = localePath(locale, "/glossary");
		const url = new URL(path, origin).href;
		return publicHead(origin, path, locale, g.title, g.description, {
			jsonLd: [
				{
					"@context": "https://schema.org",
					"@type": "DefinedTermSet",
					"@id": url,
					name: g.title,
					description: g.description,
					inLanguage: intlLocales[locale],
					hasDefinedTerm: g.groups.flatMap((group) =>
						group.entries.map((entry) => ({
							"@type": "DefinedTerm",
							"@id": new URL(`${path}/${entry.id}`, origin).href,
							url: new URL(`${path}/${entry.id}`, origin).href,
							name: entry.term,
							description: entry.definition,
							inDefinedTermSet: url,
						})),
					),
				},
				breadcrumbJsonLd(origin, [
					{ name: "NFE", path: `/${locale}` },
					{ name: g.title, path },
				]),
			],
		});
	},
	component: Page,
});
function Page() {
	const { locale } = Route.useLoaderData();
	const g = glossary[locale];
	return (
		<main>
			<PublicPageLayout
				locale={locale}
				title={g.title}
				intro={<p>{g.intro}</p>}
			>
				<nav
					aria-label={g.title}
					className="flex flex-wrap gap-x-4 gap-y-2 text-sm"
				>
					{g.groups.map((group) => (
						<a
							key={group.title}
							href={`#${slug(group.title)}`}
							className={publicPageLinkClass}
						>
							{group.title}
						</a>
					))}
				</nav>
				{g.groups.map((group) => (
					<div
						key={group.title}
						id={slug(group.title)}
						className="scroll-mt-20"
					>
						<PublicPageSection title={group.title}>
							<dl className="space-y-5">
								{group.entries.map((entry) => (
									<div key={entry.id} id={entry.id} className="scroll-mt-20">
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
											{entry.href && (
												<>
													{" "}
													<a
														href={localePath(locale, entry.href)}
														className={publicPageLinkClass}
													>
														{glossaryMessages[locale].profiles}
													</a>
												</>
											)}
										</dd>
									</div>
								))}
							</dl>
						</PublicPageSection>
					</div>
				))}
				<p>
					<a href={localePath(locale, "/blog")} className={publicPageLinkClass}>
						{blogMessages[locale].explore}
					</a>
				</p>
			</PublicPageLayout>
		</main>
	);
}
function slug(value: string) {
	return value
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}
