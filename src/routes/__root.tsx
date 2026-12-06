import barlow from "@fontsource/barlow/files/barlow-latin-400-normal.woff2?url";
import oswald from "@fontsource-variable/oswald/files/oswald-latin-wght-normal.woff2?url";
import type { QueryClient } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	type ErrorComponentProps,
	HeadContent,
	Outlet,
	Scripts,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ClientDiagnostics } from "../components/client-diagnostics";
import { PageContainer } from "../components/page-container";
import { PlatformRegistration } from "../components/platform-registration";
import { ReplayConsent } from "../components/replay-consent";
import { RouteError, RouteNotFound } from "../components/route-states";
import { requestIdMeta } from "../lib/error-tracking";
import { statusTitle } from "../lib/page-title";
import { PlatformTheme, themeBootstrap } from "../lib/platform-theme";
import { currentRequestId } from "../lib/request-id";
import styles from "../styles.css?url";

const preloadFont = (href: string) => ({
	rel: "preload",
	href,
	as: "font",
	type: "font/woff2",
	crossOrigin: "anonymous" as const,
});

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
	{
		head: ({ matches }) => ({
			meta: [
				{ charSet: "utf-8" },
				{
					name: "viewport",
					content: "width=device-width, initial-scale=1, viewport-fit=cover",
				},
				{ title: statusTitle(matches) },
				{ name: "robots", content: "noindex, nofollow" },
			],
			links: [
				preloadFont(oswald),
				preloadFont(barlow),
				{ rel: "stylesheet", href: styles },
				{
					rel: "icon",
					href: "/icons/48.png",
					type: "image/png",
					sizes: "48x48",
				},
				{ rel: "manifest", href: "/manifest.webmanifest" },
				{ rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
			],
			scripts: [
				{
					src: "https://umami.msadawaheri.fr/script.js",
					defer: true,
					"data-website-id": "580c2b47-7dce-46e0-b352-e1292572eed5",
				},
			],
		}),
		component: Outlet,
		shellComponent: Document,
		notFoundComponent: RootNotFound,
		errorComponent: RootError,
	},
);
function RootError({ error }: ErrorComponentProps) {
	return (
		<PageContainer as="main" className="py-8">
			<RouteError error={error} />
		</PageContainer>
	);
}
function Document({ children }: { children: ReactNode }) {
	const nonce = useRouter().options.ssr?.nonce;
	const requestId = currentRequestId();
	const { path, locale } = useRouterState({
		select: (state) => ({
			path: state.location.pathname,
			locale: state.matches
				.map(
					(match) =>
						(match.loaderData as { locale?: string } | undefined)?.locale,
				)
				.find(Boolean),
		}),
	});
	return (
		<html
			lang={locale ?? (path.startsWith("/en") ? "en" : "fr")}
			suppressHydrationWarning
		>
			<head>
				<HeadContent />
				{requestId ? <meta name={requestIdMeta} content={requestId} /> : null}
				<script nonce={nonce} suppressHydrationWarning>
					{themeBootstrap}
				</script>
			</head>
			<body className="bg-background text-foreground">
				<PlatformTheme>
					<PlatformRegistration />
					<ClientDiagnostics />
					{children}
					<ReplayConsent
						locale={
							locale === "en" || (!locale && path.startsWith("/en"))
								? "en"
								: "fr"
						}
					/>
				</PlatformTheme>
				<Scripts />
			</body>
		</html>
	);
}
function RootNotFound() {
	return (
		<PageContainer as="main" className="py-8">
			<RouteNotFound />
		</PageContainer>
	);
}
