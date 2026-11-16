import { createServerFn } from "@tanstack/react-start";
import { z } from "zod/mini";
import { routeLocale } from "./public-locale";
import { publicPageContext } from "./public-pages.server";
export const getPublicPageContext = createServerFn({ method: "GET" }).handler(
	() => publicPageContext(),
);
export const LocalePageSchema = z.strictObject({
	locale: z.enum(["fr", "en"]),
});
/** Context for a page whose locale comes from its URL, never from the reader. */
export const getLocalePageContext = createServerFn({ method: "GET" })
	.validator((value: unknown) => LocalePageSchema.parse(value))
	.handler(({ data }) => publicPageContext(data.locale));
export function loadLocalePage({ params }: { params: { locale: string } }) {
	return getLocalePageContext({
		data: { locale: routeLocale(params.locale) },
	});
}
