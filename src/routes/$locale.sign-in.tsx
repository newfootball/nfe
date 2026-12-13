import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { AuthForm } from "../components/auth-form";
import { Notice } from "../components/auth-shell";
import { accountDeletionMessages } from "../lib/account-deletion-messages";
import { AUTH_ACTIONS, type AuthAction } from "../lib/auth-intent";
import { getGoogleAvailability } from "../lib/oauth-availability";
import { titleHead } from "../lib/page-title";
import { recoveryMessages } from "../lib/recovery-messages";

const notices = [
	"account-deletion",
	"google-account-exists",
	"google-no-account",
] as const;
type SignInNotice = (typeof notices)[number];
export const Route = createFileRoute("/$locale/sign-in")({
	validateSearch: (
		search: Record<string, unknown>,
	): {
		oauth?: string;
		returnTo: string;
		notice?: SignInNotice;
		reason?: AuthAction;
	} => ({
		notice: notices.find((notice) => notice === search.notice),
		oauth: search.oauth === "failed" ? "failed" : "",
		returnTo: typeof search.returnTo === "string" ? search.returnTo : "",
		reason: AUTH_ACTIONS.find((action) => action === search.reason),
	}),
	search: { middlewares: [stripSearchParams({ oauth: "", returnTo: "" })] },
	loader: () => getGoogleAvailability(),
	head: ({ match, params }) => titleHead(match, params.locale, "signIn"),
	component: AuthPage,
});
function AuthPage() {
	const { locale, queryClient } = Route.useRouteContext();
	const { returnTo, oauth, notice, reason } = Route.useSearch();
	const google = Route.useLoaderData();
	return (
		<>
			{notice && (
				<div className="max-w-sm mx-auto mb-5">
					<Notice>
						{notice === "account-deletion"
							? accountDeletionMessages[locale].accepted
							: notice === "google-account-exists"
								? recoveryMessages[locale].googleExists
								: recoveryMessages[locale].googleNoAccount}
					</Notice>
				</div>
			)}
			<AuthForm
				locale={locale}
				queryClient={queryClient}
				returnTo={returnTo}
				reason={reason}
				oauth={oauth}
				google={google}
			/>
		</>
	);
}
