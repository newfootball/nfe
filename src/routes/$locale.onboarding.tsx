import { createFileRoute, redirect } from "@tanstack/react-router";
import { OnboardingForm } from "../components/profile/onboarding-form";
import { SignOutButton } from "../components/sign-out-button";
import { titleHead } from "../lib/page-title";
import { getOwnProfile } from "../lib/profile";
export const Route = createFileRoute("/$locale/onboarding")({
	loader: async ({ params }) => {
		const r = await getOwnProfile();
		if (!r.ok) {
			if (r.error === "unauthorized")
				throw redirect({
					to: "/$locale/sign-in",
					params: { locale: params.locale },
					search: { returnTo: `/${params.locale}/onboarding` },
				});
			throw new Error("Profile unavailable");
		}
		if (r.value.initialized && r.value.profile?.isOnboarded)
			throw redirect({
				to: "/$locale/profile",
				params: { locale: params.locale },
			});
		return r.value;
	},
	staleTime: 0,
	gcTime: 0,
	head: ({ match, params }) => titleHead(match, params.locale, "onboarding"),
	component: Page,
});
function Page() {
	const own = Route.useLoaderData();
	const { locale, queryClient } = Route.useRouteContext();
	return (
		<div className="space-y-8">
			<OnboardingForm own={own} locale={locale} />
			<SignOutButton locale={locale} queryClient={queryClient} />
		</div>
	);
}
