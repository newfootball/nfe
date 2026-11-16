import barlow from "@fontsource/barlow/files/barlow-latin-400-normal.woff2?url";
import oswald from "@fontsource-variable/oswald/files/oswald-latin-wght-normal.woff2?url";
import type { QueryClient } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	HeadContent,
	Link,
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
import { Button } from "../components/ui/button";
import { messages } from "../lib/messages";
import { PlatformTheme, themeBootstrap } from "../lib/platform-theme";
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
		head: () => ({
			meta: [
				{ charSet: "utf-8" },
				{ name: "viewport", content: "width=device-width, initial-scale=1" },
				{ title: "Next Football Experience" },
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
		notFoundComponent: NotFound,
		errorComponent: RouteError,
	},
);
function RouteError() {
	const router = useRouter();
	return (
		<main className="p-8">
			<h1>
				{messages.fr.error} / {messages.en.error}
			</h1>
			<Button onClick={() => router.invalidate()}>
				{messages.fr.retry} / {messages.en.retry}
			</Button>
		</main>
	);
}
function Document({ children }: { children: ReactNode }) {
	const nonce = useRouter().options.ssr?.nonce;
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
function NotFound() {
	return (
		<PageContainer as="main" className="py-8">
			<h1>
				{messages.fr.missing} / {messages.en.missing}
			</h1>
			<Link to="/$locale" params={{ locale: "fr" }}>
				{messages.fr.home}
			</Link>
		</PageContainer>
	);
}
