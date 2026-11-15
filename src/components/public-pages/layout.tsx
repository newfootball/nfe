import type { ReactNode } from "react";
import { publicEnv } from "../../lib/env-public";
import { legalUi } from "../../lib/legal";
import type { PublicPageLocale } from "../../lib/public-page-content";
import { cn } from "../../lib/utils";
import { PageContainer } from "../page-container";
import { SiteFooter } from "../site-footer";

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

export function PublicSiteBar({ locale }: PublicPageProps) {
	return (
		<div className="border-b border-hair bg-background/95">
			<PageContainer className="flex items-center h-13">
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
						className="size-9 rounded-full bg-background ring-1 ring-hair"
					/>
					NFE
				</a>
			</PageContainer>
		</div>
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
