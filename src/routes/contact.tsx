import { createFileRoute } from "@tanstack/react-router";
import { ContactPage } from "../components/public-pages/contact";
import { getContactToken } from "../lib/contact";
import { publicPageContent } from "../lib/public-page-content";
import { getPublicPageContext } from "../lib/public-pages";
import { publicHead } from "../lib/seo";
export const Route = createFileRoute("/contact")({
	loader: async () => {
		const [context, form] = await Promise.all([
			getPublicPageContext(),
			getContactToken(),
		]);
		return { ...context, ...form };
	},
	staleTime: 0,
	gcTime: 0,
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { locale, origin } = loaderData;
		const t = publicPageContent[locale]["contact"];
		return publicHead(origin, "/contact", locale, t.title, t.description);
	},
	component: Page,
});
function Page() {
	const { locale, token, available, challengeSiteKey } = Route.useLoaderData();
	return (
		<main>
			<ContactPage
				locale={locale}
				token={token}
				available={available}
				challengeSiteKey={challengeSiteKey}
			/>
		</main>
	);
}
