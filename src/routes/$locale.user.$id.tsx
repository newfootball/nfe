import { createFileRoute, notFound } from "@tanstack/react-router";
import { Posts } from "../components/feed/posts";
import { Icon } from "../components/home/icon";
import { ProfileView } from "../components/profile/profile-view";
import { RouteNotFound } from "../components/route-states";
import { feedOptions } from "../lib/feed";
import { getPublicProfile } from "../lib/profile";
import { profileMessages } from "../lib/profile-messages";
import { getPublicPageContext } from "../lib/public-pages";
import { publicHead } from "../lib/seo";
export const Route = createFileRoute("/$locale/user/$id")({
	loader: async ({ params, context }) => {
		const [r, seo] = await Promise.all([
			getPublicProfile({ data: { id: params.id } }),
			getPublicPageContext(),
		]);
		if (!r.ok) {
			if (r.error === "invalid") throw notFound();
			throw new Error("Profile unavailable");
		}
		if (!r.value) throw notFound();
		await context.queryClient.ensureInfiniteQueryData(
			feedOptions(context.locale, { authorId: params.id }),
		);
		return { profile: r.value, seo };
	},
	head: ({ loaderData, params }) =>
		loaderData
			? publicHead(
					loaderData.seo.origin,
					`/${params.locale}/user/${encodeURIComponent(params.id)}`,
					params.locale === "en" ? "en" : "fr",
					loaderData.profile.name ?? "NFE",
					loaderData.profile.biography ?? "Next Football Experience",
				)
			: {},
	staleTime: 0,
	notFoundComponent: RouteNotFound,
	component: Page,
});
function Page() {
	const { profile } = Route.useLoaderData();
	const { locale } = Route.useRouteContext();
	return (
		<>
			<ProfileView profile={profile} locale={locale} />
			<Posts
				locale={locale}
				authorId={profile.id}
				heading={profileMessages[locale].posts}
				empty={
					<p className="flex flex-col items-center gap-3 py-12 text-center text-sm text-muted-foreground">
						<Icon name="video" className="size-8" />
						{profileMessages[locale].noPosts}
					</p>
				}
			/>
		</>
	);
}
