import { notFound, redirect, rootRouteId } from "@tanstack/react-router";
import { getPreferredLocale } from "./locale";
import type { Locale } from "./messages";

export const LOCALES = ["fr", "en"] as const satisfies readonly Locale[];

export function routeLocale(value: string): Locale {
	if (value !== "fr" && value !== "en")
		throw notFound({ routeId: rootRouteId });
	return value;
}

export function localePath(locale: Locale, path: string) {
	return `/${locale}${path === "/" ? "" : path}`;
}

export function switchLocalePath(pathname: string, locale: Locale) {
	const match = pathname.match(/^\/(fr|en)(\/.*)?$/);
	return `/${locale}${match?.[2] ?? ""}`;
}

/**
 * Un-prefixed public URLs stay reachable and send readers to their language.
 * A fresh object per route: the router writes each route's id onto its options.
 */
export const preferredLocaleRedirect = () => ({
	beforeLoad: async ({
		location,
	}: {
		location: { pathname: string; searchStr: string };
	}) => {
		throw redirect({
			href: `/${await getPreferredLocale()}${location.pathname}${location.searchStr}`,
		});
	},
});
