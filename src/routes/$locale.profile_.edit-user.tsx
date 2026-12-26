import { createFileRoute, redirect } from "@tanstack/react-router";
import { ProfileForm } from "../components/profile/profile-form";
import { titleHead } from "../lib/page-title";
import { getOwnProfile } from "../lib/profile";
import { PROFILE_TABS, type ProfileTab } from "../lib/profile-contract";
export const Route = createFileRoute("/$locale/profile_/edit-user")({
	validateSearch: (s: Record<string, unknown>): { tab?: ProfileTab } => {
		const tab = PROFILE_TABS.find((v) => v === s.tab);
		return tab ? { tab } : {};
	},
	loader: async ({ params }) => {
		const r = await getOwnProfile();
		if (!r.ok) {
			if (r.error === "unauthorized")
				throw redirect({
					to: "/$locale/sign-in",
					params: { locale: params.locale },
					search: { returnTo: `/${params.locale}/profile/edit-user` },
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
	head: ({ match, params }) => titleHead(match, params.locale, "editProfile"),
	component: Page,
});
function Page() {
	const own = Route.useLoaderData();
	const { locale } = Route.useRouteContext();
	const { tab } = Route.useSearch();
	return (
		<ProfileForm key={own.id} own={own} locale={locale} initialTab={tab} />
	);
}
