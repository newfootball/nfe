import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { AccountDeletionForm } from "../components/account-deletion-form";
import { GoogleLink, type GoogleLinkOutcome } from "../components/google-link";
import { NotificationPreferencesForm } from "../components/notification-preferences";
import { BlockedAccounts } from "../components/safety/blocked-accounts";
import {
	Chevron,
	SettingsHeader,
	SettingsLinks,
	SettingsSection,
} from "../components/settings";
import { accountExportMessages } from "../lib/account-export-messages";
import { getSession } from "../lib/auth";
import { notificationMessages } from "../lib/notification-messages";
import { getGoogleLink } from "../lib/oauth-link";
import { titleHead } from "../lib/page-title";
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
		const [r, google, session] = await Promise.all([
			getVerification(),
			getGoogleLink(),
			getSession(),
		]);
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
		return {
			email: r.value.email,
			hasPassword: r.value.hasPassword,
			google: google.ok ? google.value : null,
			viewerId: session.ok && session.value ? session.value.id : null,
		};
	},
	staleTime: 0,
	gcTime: 0,
	head: ({ match, params }) =>
		titleHead(match, params.locale, "accountSecurity"),
	component: Page,
});
function Page() {
	const { email, hasPassword, google, viewerId } = Route.useLoaderData();
	const { google: outcome } = Route.useSearch();
	const { locale } = Route.useRouteContext();
	const t = profileMessages[locale];
	const access = recoveryMessages[locale];
	return (
		<section>
			<SettingsHeader eyebrow={t.space} title={t.security} />
			<SettingsSection title={t.email}>
				<input
					aria-label={t.email}
					className="w-full max-w-md h-11 rounded-md border border-hair outline-none px-3 bg-transparent text-[15px] text-foreground/80"
					value={email}
					readOnly
					type="email"
				/>
				<p className="leading-relaxed text-[13px] text-muted-foreground">
					{t.emailReadonly}
				</p>
			</SettingsSection>
			<SettingsSection title={t.password}>
				<SettingsLinks>
					{(["change", "settings", "forgot"] as const).map((flow) => (
						<li key={flow}>
							<Link
								to="/$locale/recovery"
								params={{ locale }}
								search={{ flow }}
							>
								{flow === "change"
									? access.change
									: flow === "settings"
										? access.verify
										: access.forgot}
								<Chevron />
							</Link>
						</li>
					))}
				</SettingsLinks>
			</SettingsSection>
			{google?.available && (
				<GoogleLink
					locale={locale}
					linked={google.linked}
					hasPassword={google.hasPassword}
					outcome={outcome}
				/>
			)}
			{viewerId && (
				<SettingsSection title={notificationMessages[locale].title}>
					<NotificationPreferencesForm viewerId={viewerId} locale={locale} />
				</SettingsSection>
			)}
			<BlockedAccounts locale={locale} />
			<SettingsSection title={t.myData}>
				<SettingsLinks>
					<li>
						<Link to="/$locale/profile/my-data" params={{ locale }}>
							{accountExportMessages[locale].request}
							<Chevron />
						</Link>
					</li>
				</SettingsLinks>
			</SettingsSection>
			<AccountDeletionForm locale={locale} hasPassword={hasPassword} />
		</section>
	);
}
