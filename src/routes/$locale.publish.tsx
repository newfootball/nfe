import {
	createFileRoute,
	redirect,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import { PublishForm } from "../components/media/publish-form";
import { Button } from "../components/ui/button";
import { mediaMessages } from "../lib/media-messages";
import { messages } from "../lib/messages";
import { titleHead } from "../lib/page-title";
import { getOwnProfile } from "../lib/profile";
export const Route = createFileRoute("/$locale/publish")({
	loader: async ({ params }) => {
		const result = await getOwnProfile();
		if (!result.ok) {
			if (result.error === "unauthorized")
				throw redirect({
					to: "/$locale/sign-in",
					params: { locale: params.locale },
					search: { returnTo: `/${params.locale}/publish` },
				});
			throw new Error("Profile unavailable");
		}
		if (!result.value.initialized || !result.value.profile?.isOnboarded)
			throw redirect({
				to: "/$locale/onboarding",
				params: { locale: params.locale },
			});
		return result.value;
	},
	staleTime: 0,
	gcTime: 0,
	headers: () => ({ "Cache-Control": "private, no-store" }),
	pendingComponent: Pending,
	errorComponent: Failure,
	head: ({ match, params }) => titleHead(match, params.locale, "publish"),
	component: Page,
});
function Page() {
	const currentViewer = Route.useLoaderData();
	const { locale } = Route.useRouteContext();
	return (
		<PublishForm
			key={currentViewer.id}
			viewerId={currentViewer.id}
			locale={locale}
		/>
	);
}

function useLocale() {
	return useRouterState({
		select: (state) =>
			state.location.pathname.startsWith("/en/")
				? ("en" as const)
				: ("fr" as const),
	});
}
function Pending() {
	return <p role="status">{messages[useLocale()].loading}</p>;
}
function Failure() {
	const locale = useLocale(),
		t = mediaMessages[locale],
		router = useRouter();
	return (
		<section role="alert" className="flex flex-col items-start gap-4">
			<p>{t.errors.unavailable}</p>
			<Button onClick={() => router.invalidate()}>
				{messages[locale].retry}
			</Button>
		</section>
	);
}
