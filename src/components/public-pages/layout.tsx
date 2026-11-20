import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { authMessages } from "../../lib/auth-messages";
import { publicEnv } from "../../lib/env-public";
import { badgeOptions } from "../../lib/home";
import { homeMessages } from "../../lib/home-messages";
import { legalUi } from "../../lib/legal";
import { localePath } from "../../lib/public-locale";
import { publicBarMessages } from "../../lib/public-messages";
import type { PublicPageLocale } from "../../lib/public-page-content";
import { cn } from "../../lib/utils";
import { Jersey } from "../home/jersey";
import { PageContainer } from "../page-container";
import { SiteFooter } from "../site-footer";
import { buttonVariants } from "../ui/button";

export type PublicPageProps = { locale: PublicPageLocale };

export const publicPageLinkClass =
	"rounded-sm underline underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Article only: the host route owns the document, main landmark and metadata. */
export function PublicPageLayout({
	locale,
	title,
	intro,
	children,
	wide = false,
}: PublicPageProps & {
	title: string;
	intro?: ReactNode;
	children: ReactNode;
	wide?: boolean;
}) {
	return (
		<>
			<PublicSiteBar locale={locale} />
			<PageContainer
				as="article"
				lang={locale}
				className="py-12 text-foreground sm:py-16"
			>
				<header className="border-b border-border mb-10 pb-8 sm:mb-12">
					<div aria-hidden="true" className="h-1 w-12 mb-6 bg-primary" />
					<h1 className="max-w-3xl font-oswald text-4xl font-bold leading-tight tracking-tight text-balance sm:text-5xl">
						{title}
					</h1>
					{intro && (
						<div className="max-w-2xl mt-5 text-lg leading-relaxed text-muted-foreground">
							{intro}
						</div>
					)}
				</header>
				<div
					className={cn(
						"space-y-10 text-base leading-relaxed sm:space-y-12",
						!wide && "max-w-3xl",
					)}
				>
					{children}
				</div>
			</PageContainer>
			<SiteFooter locale={locale} />
		</>
	);
}

const barLink =
	"shrink-0 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function PublicSiteBar({ locale }: PublicPageProps) {
	const t = publicBarMessages[locale];
	const auth = authMessages[locale];
	const badge = useQuery(badgeOptions).data;
	return (
		<header className="border-b border-hair bg-background/95">
			<PageContainer className="flex items-center gap-5 h-13">
				<a
					href={`/${locale}`}
					aria-label={`${publicEnv.VITE_APP_NAME} — ${legalUi[locale].home}`}
					className="flex items-center gap-2.5 rounded-sm font-display font-semibold tracking-[0.12em] uppercase text-[21px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<img
						src="/logo-mark.png"
						alt=""
						width={36}
						height={36}
						className="size-9 rounded-full ring-1 ring-hair bg-background"
					/>
					NFE
				</a>
				<nav
					aria-label={t.nav}
					className="hidden items-center gap-5 ml-4 text-[13px] md:flex"
				>
					<a href={`/${locale}/explore`} className={barLink}>
						{t.explore}
					</a>
					<a href={localePath(locale, "/players")} className={barLink}>
						{t.players}
					</a>
					<a href={localePath(locale, "/clubs")} className={barLink}>
						{t.clubs}
					</a>
					<a href={localePath(locale, "/about-us")} className={barLink}>
						{t.about}
					</a>
				</nav>
				<div className="flex items-center gap-2 ml-auto">
					{badge ? (
						<a
							href={`/${locale}/profile`}
							aria-label={homeMessages[locale].profile}
							className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<Jersey
								number={badge.jerseyNumber}
								name={badge.name}
								image={badge.image}
								size={30}
								own
							/>
						</a>
					) : (
						<>
							<a
								href={`/${locale}/sign-in`}
								className={buttonVariants({ variant: "ghost", size: "sm" })}
							>
								{auth.signIn}
							</a>
							<a
								href={localePath(locale, "/sign-up")}
								className={buttonVariants({ size: "sm" })}
							>
								{auth.signUp}
							</a>
						</>
					)}
				</div>
			</PageContainer>
		</header>
	);
}

export function PublicPageSection({
	title,
	children,
}: {
	title: string;
	children?: ReactNode;
}) {
	return (
		<section className="space-y-4">
			<h2 className="font-oswald text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">
				{title}
			</h2>
			{children}
		</section>
	);
}
