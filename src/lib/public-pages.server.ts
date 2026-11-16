import "@tanstack/react-start/server-only";
import {
	getRequest,
	setCookie,
	setResponseHeader,
} from "@tanstack/react-start/server";
import { readLocale } from "./locale.server";
import type { Locale } from "./messages";
import { isIndexable } from "./seo";

// Only the canonical production host is indexable; previews and local stay noindex.
export async function publicPageContext(locale?: Locale) {
	const origin = new URL(getRequest().url).origin;
	setResponseHeader("Cache-Control", "private, no-store");
	setResponseHeader("Vary", "Cookie, Accept-Language");
	if (!isIndexable(origin))
		setResponseHeader("X-Robots-Tag", "noindex, nofollow");
	return { locale: locale ?? (await readLocale()), origin };
}
export function continueSplash(request: Request) {
	setCookie("seen_splash", "true", {
		path: "/",
		maxAge: 31536000,
		sameSite: "lax",
		secure: new URL(request.url).protocol === "https:",
	});
	return new Response(null, {
		status: 303,
		headers: { Location: "/", "Cache-Control": "private, no-store" },
	});
}
