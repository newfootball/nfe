import { createFileRoute, notFound } from "@tanstack/react-router";
import {
	LegalRoutePage,
	legalRouteOptions,
} from "../components/public-pages/legal-route";
import { sellsOffers } from "../lib/legal/entity";
export const Route = createFileRoute("/$locale_/sales-terms")({
	...legalRouteOptions("/sales-terms"),
	beforeLoad: () => {
		if (!sellsOffers()) throw notFound();
	},
	component: Page,
});
function Page() {
	const { locale } = Route.useLoaderData();
	return <LegalRoutePage path="/sales-terms" locale={locale} />;
}
