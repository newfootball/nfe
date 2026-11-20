import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { AuthForm } from "../components/auth-form";
import { getGoogleAvailability } from "../lib/oauth-availability";
import { titleHead } from "../lib/page-title";

export const Route = createFileRoute("/$locale/sign-up")({
	validateSearch: (search: Record<string, unknown>): { returnTo: string } => ({
		returnTo: typeof search.returnTo === "string" ? search.returnTo : "",
	}),
	search: { middlewares: [stripSearchParams({ returnTo: "" })] },
	loader: () => getGoogleAvailability(),
	head: ({ match, params }) => titleHead(match, params.locale, "signUp"),
	component: SignUpPage,
});
function SignUpPage() {
	const { locale, queryClient } = Route.useRouteContext();
	const { returnTo } = Route.useSearch();
	const google = Route.useLoaderData();
	return (
		<AuthForm
			locale={locale}
			queryClient={queryClient}
			returnTo={returnTo}
			google={google}
			signup
		/>
	);
}
