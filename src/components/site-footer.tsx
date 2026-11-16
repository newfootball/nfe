import { Link, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { authMessages } from "../lib/auth-messages";
import {
	cityLabel,
	DIRECTORY_CITIES,
	DIRECTORY_POSITIONS,
	DIRECTORY_TYPES,
	directoryLabels,
	directoryTitle,
} from "../lib/directory-catalog";
import { legalEntity } from "../lib/legal/entity";
import { legalLinks } from "../lib/legal/links";
import { type Locale, messages } from "../lib/messages";
import { usePlatformTheme } from "../lib/platform-theme";
import { localePath, switchLocalePath } from "../lib/public-locale";
import { cn } from "../lib/utils";
import { PageContainer } from "./page-container";
import { ReplayConsentLink } from "./replay-consent";

const copy = {
	fr: {
		label: "Navigation secondaire",
		platform: "Plateforme",
		explore: "Explorer",
		publish: "Publier une vidéo",
		messages: "Messages",
		directories: "Annuaires",
		positions: "Par poste",
		cities: "Par ville",
		allPositions: "Tous les postes",
		legal: "Légal",
		resources: "Ressources",
		about: "À propos",
		language: "English",
		rights: "Tous droits réservés.",
	},
	en: {
		label: "Secondary navigation",
		platform: "Platform",
		explore: "Explore",
		publish: "Post a video",
		messages: "Messages",
		directories: "Directories",
		positions: "By position",
		cities: "By city",
		allPositions: "All positions",
		legal: "Legal",
		resources: "Resources",
		about: "About",
		language: "Français",
		rights: "All rights reserved.",
	},
} as const satisfies Record<Locale, Record<string, string>>;

const RESOURCE_PATHS = new Set<string>(["/glossary", "/site-map", "/contact"]);
const FEATURED_POSITIONS = DIRECTORY_POSITIONS.filter((position) =>
	[
		"goalkeeper",
		"centre-back",
		"defensive-midfielder",
		"attacking-midfielder",
		"right-winger",
		"striker",
	].includes(position),
);
const FEATURED_CITIES = DIRECTORY_CITIES.slice(0, 6);

const linkClass =
	"rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function Column({ title, children }: { title: string; children: ReactNode }) {
	return (
		<div className="min-w-0">
			<h2 className="mb-3 font-display font-semibold uppercase tracking-[0.14em] text-[11px] text-foreground">
				{title}
			</h2>
			<ul className="space-y-2">{children}</ul>
		</div>
	);
}

function Item({ href, children }: { href: string; children: ReactNode }) {
	return (
		<li>
			<a href={href} className={linkClass}>
				{children}
			</a>
		</li>
	);
}

export function SiteFooter({
	locale,
	languageSwitch,
	className,
}: {
	locale: Locale;
	languageSwitch?: (className: string) => ReactNode;
	className?: string;
}) {
	const t = copy[locale];
	const { toggle } = usePlatformTheme();
	const other = locale === "fr" ? "en" : "fr";
	const pathname = useLocation({ select: (location) => location.pathname });
	const to = (path: string) => localePath(locale, path);
	const legal = legalLinks[locale].filter(
		(link) => !RESOURCE_PATHS.has(link.path),
	);
	const resources = legalLinks[locale].filter((link) =>
		RESOURCE_PATHS.has(link.path),
	);
	return (
		<footer
			lang={locale}
			className={cn("border-t border-hair bg-background text-sm", className)}
		>
			<PageContainer as="nav" aria-label={t.label} className="py-12 sm:py-14">
				<div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] lg:gap-12">
					<div className="space-y-4 max-w-xs">
						<Link
							to="/$locale"
							params={{ locale }}
							className="inline-flex items-center gap-2.5 font-display text-lg font-semibold uppercase tracking-[0.12em]"
						>
							<img
								src="/logo-mark.png"
								alt=""
								width={36}
								height={36}
								className="size-9 rounded-full ring-1 ring-hair"
							/>
							NFE
						</Link>
						<p className="leading-relaxed text-muted-foreground">
							{messages[locale].intro}
						</p>
						<a href={`mailto:${legalEntity.email}`} className={linkClass}>
							{legalEntity.email}
						</a>
					</div>
					<div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3">
						<Column title={t.platform}>
							<li>
								<Link
									to="/$locale/explore"
									params={{ locale }}
									search={{ q: "", tab: "users" }}
									className={linkClass}
								>
									{t.explore}
								</Link>
							</li>
							<li>
								<Link
									to="/$locale/publish"
									params={{ locale }}
									className={linkClass}
								>
									{t.publish}
								</Link>
							</li>
							<li>
								<Link
									to="/$locale/messages"
									params={{ locale }}
									className={linkClass}
								>
									{t.messages}
								</Link>
							</li>
							<li>
								<Link
									to="/$locale/profile"
									params={{ locale }}
									className={linkClass}
								>
									{authMessages[locale].private}
								</Link>
							</li>
							<li>
								<Link
									to="/$locale/about-us"
									params={{ locale }}
									className={linkClass}
								>
									{t.about}
								</Link>
							</li>
						</Column>
						<Column title={t.directories}>
							{DIRECTORY_TYPES.map((type) => (
								<Item key={type} href={to(`/${type}`)}>
									{directoryLabels[locale][type]}
								</Item>
							))}
						</Column>
						<Column title={t.positions}>
							{FEATURED_POSITIONS.map((position) => (
								<Item key={position} href={to(`/players/${position}`)}>
									{directoryTitle(locale, {
										type: "players",
										position,
										page: 1,
									})}
								</Item>
							))}
							<Item href={to("/site-map")}>{t.allPositions}</Item>
						</Column>
						<Column title={t.cities}>
							{FEATURED_CITIES.map((city) => (
								<Item key={city} href={to(`/players/city/${city}`)}>
									{cityLabel(city)}
								</Item>
							))}
						</Column>
						<Column title={t.legal}>
							{legal.map((link) => (
								<Item key={link.path} href={to(link.path)}>
									{link.label}
								</Item>
							))}
							<li>
								<ReplayConsentLink
									locale={locale}
									className={`${linkClass} text-left`}
								/>
							</li>
						</Column>
						<Column title={t.resources}>
							{resources.map((link) => (
								<Item key={link.path} href={to(link.path)}>
									{link.label}
								</Item>
							))}
						</Column>
					</div>
				</div>
				<div className="flex flex-col-reverse gap-4 border-t border-hair mt-12 pt-6 text-xs sm:flex-row sm:items-center sm:justify-between">
					<p className="text-muted-foreground">
						© {new Date().getFullYear()} {legalEntity.brand}. {t.rights}
					</p>
					<div className="flex flex-wrap items-center gap-x-5 gap-y-2">
						{languageSwitch ? (
							languageSwitch(linkClass)
						) : (
							<a
								href={switchLocalePath(pathname, other)}
								lang={other}
								className={linkClass}
							>
								{t.language}
							</a>
						)}
						<button type="button" onClick={toggle} className={linkClass}>
							{messages[locale].theme}
						</button>
					</div>
				</div>
			</PageContainer>
		</footer>
	);
}
