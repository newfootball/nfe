import { createFileRoute, notFound } from "@tanstack/react-router";
import { Posts } from "../components/feed/posts";
import { Icon } from "../components/home/icon";
import { ProfileView } from "../components/profile/profile-view";
import { RouteNotFound } from "../components/route-states";
import { feedOptions } from "../lib/feed";
import { getPublicProfile } from "../lib/profile";
import { profileMessages } from "../lib/profile-messages";
import { getLocalePageContext } from "../lib/public-pages";
import { profilePageJsonLd, publicHead } from "../lib/seo";
export const Route = createFileRoute("/$locale/user/$id")({
	loader: async ({ params, context }) => {
		const [r, seo] = await Promise.all([
			getPublicProfile({ data: { id: params.id } }),
			getLocalePageContext({ data: { locale: context.locale } }),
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
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { profile, seo } = loaderData;
		const path = `/${seo.locale}/user/${encodeURIComponent(profile.id)}`;
		const name = profile.name ?? "NFE";
		return publicHead(
			seo.origin,
			path,
			seo.locale,
			name,
			profile.biography ?? "New Football Experience",
			{
				type: "profile",
				...(profile.image?.startsWith("/media/")
					? { image: { url: profile.image, alt: name } }
					: {}),
				jsonLd: [profilePageJsonLd(seo.origin, path, seo.locale, profile)],
			},
		);
	},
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
				compact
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
