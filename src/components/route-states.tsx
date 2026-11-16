import {
	type ErrorComponentProps,
	Link,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import { useReportError } from "../lib/error-tracking";
import { type Locale, messages } from "../lib/messages";
import { Button, buttonVariants } from "./ui/button";

export function useRouteLocale(): Locale {
	return useRouterState({
		select: (state) =>
			/^\/en(\/|$)/.test(state.location.pathname) ? "en" : "fr",
	});
}

function HomeLink({ locale }: { locale: Locale }) {
	return (
		<Link
			to="/$locale"
			params={{ locale }}
			className={buttonVariants({ variant: "outline" })}
		>
			{messages[locale].backHome}
		</Link>
	);
}

export function RouteNotFound() {
	const locale = useRouteLocale(),
		t = messages[locale];
	return (
		<section className="space-y-4">
			<h1 className="font-display text-2xl font-semibold">{t.missing}</h1>
			<p className="text-sm text-muted-foreground">{t.missingText}</p>
			<HomeLink locale={locale} />
		</section>
	);
}

export function RouteError({ error }: Partial<ErrorComponentProps>) {
	const locale = useRouteLocale(),
		router = useRouter(),
		t = messages[locale];
	useReportError(error, "route");
	return (
		<section role="alert" className="space-y-4">
			<h1 className="font-display text-2xl font-semibold">{t.error}</h1>
			<p className="text-sm text-muted-foreground">{t.errorText}</p>
			<div className="flex flex-wrap gap-3">
				<Button onClick={() => router.invalidate()}>{t.retry}</Button>
				<HomeLink locale={locale} />
			</div>
		</section>
	);
}

const bar = "rounded-md bg-muted animate-pulse";
export function RoutePending() {
	const locale = useRouteLocale();
	return (
		<div role="status" aria-live="polite" className="space-y-4">
			<span className="sr-only">{messages[locale].loading}</span>
			<div aria-hidden className={`${bar} h-7 w-1/2`} />
			<div aria-hidden className={`${bar} h-4 w-full`} />
			<div aria-hidden className={`${bar} h-4 w-5/6`} />
			<div aria-hidden className={`${bar} h-40 w-full`} />
		</div>
	);
}
