import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { CityPrompt } from "../components/geo/city-prompt";
import { OpenPrompt } from "../components/profile/open-prompt";
import { ProfileView } from "../components/profile/profile-view";
import { ScoutStatus } from "../components/scouting/scout-status";
import { Chevron, SettingsLinks } from "../components/settings";
import { SignOutButton } from "../components/sign-out-button";
import { needsCityPrompt } from "../lib/city-prompt";
import { interactionMessages } from "../lib/interactions-messages";
import { needsOpenPrompt } from "../lib/open-prompt";
import { titleHead } from "../lib/page-title";
import { postTextMessages } from "../lib/post-text-messages";
import { getOwnProfile } from "../lib/profile";
import { profileMessages } from "../lib/profile-messages";
import { scoutAccess } from "../lib/scouting-input";
export const Route = createFileRoute("/$locale/profile")({
	loader: async ({ params }) => {
		const r = await getOwnProfile();
		if (!r.ok) {
			if (r.error === "unauthorized")
				throw redirect({
					to: "/$locale/sign-in",
					params: { locale: params.locale },
					search: { returnTo: `/${params.locale}/profile` },
				});
			throw new Error("Profile unavailable");
		}
		if (!r.value.initialized || !r.value.profile?.isOnboarded)
			throw redirect({
				to: "/$locale/onboarding",
				params: { locale: params.locale },
			});
		return r.value;
	},
	staleTime: 0,
	gcTime: 0,
	head: ({ match, params }) => titleHead(match, params.locale, "profile"),
	component: Page,
});
function Page() {
	const own = Route.useLoaderData();
	const { locale, queryClient } = Route.useRouteContext();
	const t = profileMessages[locale];
	const access = own.profile
		? scoutAccess(own.profile.userType, own.verification, false)
		: "forbidden";
	return (
		<section className="space-y-8">
			{own.profile && <ProfileView profile={own.profile} locale={locale} hub />}
			{needsOpenPrompt(own.profile, own.openAnswer) && (
				<OpenPrompt locale={locale} />
			)}
			{needsCityPrompt(own) && <CityPrompt locale={locale} />}
			{(access === "pending" || access === "rejected") && (
				<ScoutStatus state={access} locale={locale} />
			)}
			<nav aria-label={t.space}>
				<p className="mb-2 font-label font-medium tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground">
					{t.space}
				</p>
				<SettingsLinks>
					<li>
						<Link to="/$locale/post/my" params={{ locale }}>
							{postTextMessages[locale].mine}
							<Chevron />
						</Link>
					</li>
					<li>
						<Link to="/$locale/profile/favorites" params={{ locale }}>
							{interactionMessages[locale].favorites}
							<Chevron />
						</Link>
					</li>
					<li>
						<Link to="/$locale/user/$id" params={{ locale, id: own.id }}>
							{t.publicProfile}
							<Chevron />
						</Link>
					</li>
					<li>
						<Link to="/$locale/profile/account-security" params={{ locale }}>
							{t.security}
							<Chevron />
						</Link>
					</li>
					{own.isAdmin && (
						<li>
							<Link
								to="/$locale/admin"
								params={{ locale }}
								search={{
									kind: "reports",
									q: "",
									status: "PENDING",
									cursor: null,
								}}
							>
								{t.admin}
								<Chevron />
							</Link>
						</li>
					)}
				</SettingsLinks>
			</nav>
			<SignOutButton locale={locale} queryClient={queryClient} />
		</section>
	);
}
