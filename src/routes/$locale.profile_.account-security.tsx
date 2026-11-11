import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { AccountDeletionForm } from "../components/account-deletion-form";
import { GoogleLink, type GoogleLinkOutcome } from "../components/google-link";
import { getGoogleLink } from "../lib/oauth-link";
import { profileMessages } from "../lib/profile-messages";
import { getVerification } from "../lib/recovery";
import { recoveryMessages } from "../lib/recovery-messages";

const outcomes = ["linked", "failed", "taken", "occupied"] as const;
export const Route = createFileRoute("/$locale/profile_/account-security")({
	validateSearch: (
		search: Record<string, unknown>,
	): { google?: GoogleLinkOutcome } => {
		const google = outcomes.find((outcome) => outcome === search.google);
		return google ? { google } : {};
	},
	loader: async ({ params }) => {
		const [r, google] = await Promise.all([getVerification(), getGoogleLink()]);
		if (!r.ok) {
			if (r.error === "unauthorized")
				throw redirect({
					to: "/$locale/sign-in",
					params: { locale: params.locale },
					search: { returnTo: `/${params.locale}/profile/account-security` },
				});
			throw new Error("Profile unavailable");
		}
		// The Google section is optional: its failure never hides account security.
		return { email: r.value.email, google: google.ok ? google.value : null };
	},
	staleTime: 0,
	gcTime: 0,
	component: Page,
});
function Page() {
	const { email, google } = Route.useLoaderData();
	const { google: outcome } = Route.useSearch();
	const { locale } = Route.useRouteContext();
	const t = profileMessages[locale];
	const access = recoveryMessages[locale];
	return (
		<section className="space-y-6">
			<h1 className="text-3xl font-bold">{t.security}</h1>
			<label>
				{t.email}
				<input
					className="block rounded border p-2"
					value={email}
					readOnly
					type="email"
				/>
			</label>
			<p>{t.emailReadonly}</p>
			<nav className="flex flex-col gap-3">
				<Link
					to="/$locale/recovery"
					params={{ locale }}
					search={{ flow: "change" }}
				>
					{access.change}
				</Link>
				<Link
					to="/$locale/recovery"
					params={{ locale }}
					search={{ flow: "settings" }}
				>
					{access.verify}
				</Link>
				<Link
					to="/$locale/recovery"
					params={{ locale }}
					search={{ flow: "forgot" }}
				>
					{access.forgot}
				</Link>
			</nav>
			{google?.available && (
				<GoogleLink
					locale={locale}
					linked={google.linked}
					hasPassword={google.hasPassword}
					outcome={outcome}
				/>
			)}
			<AccountDeletionForm locale={locale} />
		</section>
	);
}
