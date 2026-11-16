import "@tanstack/react-start/server-only";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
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
