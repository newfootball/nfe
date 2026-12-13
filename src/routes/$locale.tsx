import { useQuery } from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	notFound,
	Outlet,
	rootRouteId,
	useLocation,
	useMatches,
} from "@tanstack/react-router";
import { Icon } from "../components/home/icon";
import { Jersey } from "../components/home/jersey";
import { NotificationBell } from "../components/notification-bell";
import { PageContainer } from "../components/page-container";
import { RouteNotFound } from "../components/route-states";
import { SiteFooter } from "../components/site-footer";
import { buttonVariants } from "../components/ui/button";
import { useResumeAfterSignIn } from "../lib/auth-intent-hooks";
import { authReturnTo } from "../lib/auth-policy";
import { publicEnv } from "../lib/env-public";
import { badgeOptions } from "../lib/home";
import { homeMessages } from "../lib/home-messages";
import { mainNavItems } from "../lib/main-nav";
import { type Locale, messages, otherLocale } from "../lib/messages";
import { cn } from "../lib/utils";

export const Route = createFileRoute("/$locale")({
	beforeLoad: ({ params }) => {
		if (params.locale !== "fr" && params.locale !== "en")
			throw notFound({ routeId: rootRouteId });
		return { locale: params.locale as Locale };
	},
	notFoundComponent: RouteNotFound,
	component: Layout,
});
const navLink =
	"shrink-0 text-muted-foreground transition-colors hover:text-foreground";
const topLink = `${navLink} data-[status=active]:text-foreground`;
function ViewerJersey({ locale }: { locale: Locale }) {
	const query = useQuery(badgeOptions),
		badge = query.data;
	const returnTo = useLocation({
		select: (location) => authReturnTo(location.pathname, location.search),
	});
	if (query.isPending) return <span className="size-[30px]" />;
	if (!badge)
		return (
			<Link
				to="/$locale/sign-in"
				params={{ locale }}
				search={{ returnTo }}
				className={buttonVariants({ variant: "link", size: "inline" })}
			>
				{homeMessages[locale].signInShort}
			</Link>
		);
	return (
		<Link
			to="/$locale/profile"
			params={{ locale }}
			aria-label={homeMessages[locale].profile}
		>
			<Jersey
				number={badge.jerseyNumber}
				name={badge.name}
				image={badge.image}
				size={30}
				own
			/>
		</Link>
	);
}
function useMainNav() {
	return mainNavItems(useQuery(badgeOptions).data?.scout === true);
}
const navTo = {
	scouting: "/$locale/scouting",
	explore: "/$locale/explore",
	messages: "/$locale/messages",
} as const;
const navIcon = {
	scouting: "location",
	explore: "search",
	messages: "comment",
} as const;
const tab =
	"flex w-[62px] flex-col items-center gap-1 text-[10px] tracking-[0.01em] text-muted-foreground/70 transition-[color,transform] duration-150 active:scale-90 motion-reduce:active:scale-100 data-[status=active]:font-medium data-[status=active]:text-foreground [&[data-status=active]_svg]:animate-[tab-in_0.3s_cubic-bezier(0.3,1.6,0.5,1)]";
function BottomBar({ locale }: { locale: Locale }) {
	const t = homeMessages[locale];
	const leading = useMainNav().filter((item) => item !== "messages");
	return (
		<nav
			aria-label={messages[locale].mainNavigation}
			style={{ viewTransitionName: "bottom-bar" }}
			className="fixed inset-x-0 bottom-0 z-30 flex items-start justify-around h-[calc(68px+env(safe-area-inset-bottom))] border-t border-hair pt-2.5 bg-background/96 backdrop-blur sm:hidden"
		>
			<Link
				to="/$locale"
				params={{ locale }}
				activeOptions={{ exact: true }}
				className={tab}
			>
				<Icon name="home" className="size-[22px]" />
				{t.home}
			</Link>
			{leading.map((item) => (
				<Link key={item} to={navTo[item]} params={{ locale }} className={tab}>
					<Icon name={navIcon[item]} className="size-[22px]" />
					{t[item]}
				</Link>
			))}
			<Link
				to="/$locale/publish"
				params={{ locale }}
				aria-label={t.publish}
				className="grid place-items-center size-[46px] rounded-[14px] bg-primary text-primary-foreground transition-transform duration-150 -mt-1 active:scale-90 motion-reduce:active:scale-100"
			>
				<Icon name="plus" className="size-[22px]" strokeWidth={1.6} />
			</Link>
			<Link to={navTo.messages} params={{ locale }} className={tab}>
				<Icon name={navIcon.messages} className="size-[22px]" />
				{t.messages}
			</Link>
			<Link to="/$locale/profile" params={{ locale }} className={tab}>
				<Icon name="user" className="size-[22px]" />
				{t.me}
			</Link>
		</nav>
	);
}
const wideRoutes = new Set<string>(["/$locale/admin"]);
function Layout() {
	const { locale } = Route.useRouteContext();
	const h = homeMessages[locale];
	useResumeAfterSignIn(locale, Boolean(useQuery(badgeOptions).data));
	const nav = useMainNav();
	const wide = useMatches({
		select: (matches) => matches.some((m) => wideRoutes.has(m.routeId)),
	});
	return (
		<div className="min-h-screen">
			<header
				style={{ viewTransitionName: "site-header" }}
				className="sticky top-0 z-30 border-b border-hair bg-background/95 backdrop-blur"
			>
				<PageContainer
					size={wide ? "wide" : "default"}
					className="flex items-center gap-5 h-13"
				>
					<Link
						to="/$locale"
						params={{ locale }}
						activeOptions={{ exact: true }}
						aria-label={publicEnv.VITE_APP_NAME}
						className="relative flex items-center gap-2.5 font-display font-semibold tracking-[0.12em] uppercase text-[21px]"
					>
						<span aria-hidden className="shrink-0 w-15 sm:w-19" />
						<img
							src="/logo-mark.png"
							alt=""
							width={76}
							height={76}
							className="absolute left-0 size-15 rounded-full ring-1 ring-hair bg-background shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_18%,transparent),0_0_18px_color-mix(in_srgb,var(--primary)_22%,transparent),0_8px_20px_rgb(0_0_0/0.5)] -top-1 sm:size-19"
						/>
						NFE
					</Link>
					<nav
						aria-label={messages[locale].mainNavigation}
						className="hidden items-center gap-5 ml-4 text-[13px] sm:flex"
					>
						{nav.map((item) => (
							<Link
								key={item}
								to={navTo[item]}
								params={{ locale }}
								className={topLink}
							>
								{h[item]}
							</Link>
						))}
					</nav>
					<div className="flex items-center gap-4 ml-auto">
						<Link
							to="/$locale/publish"
							params={{ locale }}
							className={cn(
								buttonVariants({ size: "sm" }),
								"hidden sm:inline-flex",
							)}
						>
							<Icon name="plus" className="size-4" strokeWidth={1.6} />
							{h.publish}
						</Link>
						<NotificationBell locale={locale} />
						<ViewerJersey locale={locale} />
					</div>
				</PageContainer>
			</header>
			<PageContainer
				as="main"
				size={wide ? "wide" : "content"}
				className="pt-8 pb-12 sm:pt-12"
			>
				<Outlet />
			</PageContainer>
			<SiteFooter
				locale={locale}
				className="pb-[calc(68px+env(safe-area-inset-bottom))] sm:pb-0"
				languageSwitch={(className) => (
					<Link
						to="."
						params={(prev: Record<string, string>) => ({
							...prev,
							locale: otherLocale(locale),
						})}
						search={(prev: Record<string, unknown>) => prev}
						className={className}
					>
						{messages[locale].otherLanguage}
					</Link>
				)}
			/>
			<BottomBar locale={locale} />
		</div>
	);
}
