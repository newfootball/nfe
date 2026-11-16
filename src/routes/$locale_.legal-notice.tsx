import { createFileRoute } from "@tanstack/react-router";
import {
	LegalRoutePage,
	legalRouteOptions,
} from "../components/public-pages/legal-route";
export const Route = createFileRoute("/$locale_/legal-notice")({
	...legalRouteOptions("/legal-notice"),
	component: Page,
});
function Page() {
	const { locale } = Route.useLoaderData();
	return <LegalRoutePage path="/legal-notice" locale={locale} />;
}
