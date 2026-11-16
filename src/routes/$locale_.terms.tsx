import { createFileRoute } from "@tanstack/react-router";
import {
	LegalRoutePage,
	legalRouteOptions,
} from "../components/public-pages/legal-route";
export const Route = createFileRoute("/$locale_/terms")({
	...legalRouteOptions("/terms"),
	component: Page,
});
function Page() {
	const { locale } = Route.useLoaderData();
	return <LegalRoutePage path="/terms" locale={locale} />;
}
