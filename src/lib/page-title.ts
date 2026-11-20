import { messages, toLocale } from "./messages";
import { type PageTitleKey, pageTitleMessages } from "./page-title-messages";

export const SITE_TITLE = "NFE — Next Football Experience";

type TitleMatch = {
	status: "pending" | "success" | "error" | "notFound";
	_notFound?: boolean;
	params: object;
};

export function pageTitle(title: string) {
	return `${title} | NFE`;
}

function failed(match: TitleMatch) {
	return (
		match.status === "error" ||
		match.status === "notFound" ||
		match._notFound === true
	);
}

/** Leaves the title to the root head when this match ends in an error or not-found boundary. */
export function titleHead(
	match: TitleMatch,
	locale: string,
	key: PageTitleKey,
) {
	if (failed(match)) return {};
	return {
		meta: [{ title: pageTitle(pageTitleMessages[toLocale(locale)][key]) }],
	};
}

/** Root fallback: names error and not-found pages, otherwise the site. */
export function statusTitle(matches: ReadonlyArray<TitleMatch>) {
	const boundary = matches.find(failed);
	if (!boundary) return SITE_TITLE;
	const param = matches
		.map((match) => (match.params as { locale?: unknown }).locale)
		.find((value): value is string => typeof value === "string");
	const t = messages[toLocale(param ?? "fr")];
	return pageTitle(boundary.status === "error" ? t.error : t.missing);
}
