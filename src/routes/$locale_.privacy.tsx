import { createFileRoute } from "@tanstack/react-router";
import {
	LegalRoutePage,
	legalRouteOptions,
} from "../components/public-pages/legal-route";
export const Route = createFileRoute("/$locale_/privacy")({
	...legalRouteOptions("/privacy"),
	component: Page,
});
function Page() {
	const { locale } = Route.useLoaderData();
	return <LegalRoutePage path="/privacy" locale={locale} />;
}
