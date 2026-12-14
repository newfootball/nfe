import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { AuthForm } from "../components/auth-form";
import { AUTH_ACTIONS, type AuthAction } from "../lib/auth-intent";
import { getGoogleAvailability } from "../lib/oauth-availability";
import { titleHead } from "../lib/page-title";

export const Route = createFileRoute("/$locale/sign-up")({
	validateSearch: (
		search: Record<string, unknown>,
	): { returnTo: string; reason?: AuthAction } => ({
		returnTo: typeof search.returnTo === "string" ? search.returnTo : "",
		reason: AUTH_ACTIONS.find((action) => action === search.reason),
	}),
	search: { middlewares: [stripSearchParams({ returnTo: "" })] },
	loader: () => getGoogleAvailability(),
	head: ({ match, params }) => titleHead(match, params.locale, "signUp"),
	component: SignUpPage,
});
function SignUpPage() {
	const { locale, queryClient } = Route.useRouteContext();
	const { returnTo, reason } = Route.useSearch();
	const google = Route.useLoaderData();
	return (
		<AuthForm
			locale={locale}
			queryClient={queryClient}
			returnTo={returnTo}
			reason={reason}
			google={google}
			signup
		/>
	);
}
