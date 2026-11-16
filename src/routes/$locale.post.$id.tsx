import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import {
	FeedRouteError,
	FeedRoutePending,
	PostCard,
} from "../components/feed/posts";
import { ReportForm } from "../components/moderation/report-form";
import { RouteNotFound } from "../components/route-states";
import { postOptions } from "../lib/feed";
import { getPublicPageContext } from "../lib/public-pages";
import { publicHead } from "../lib/seo";
export const Route = createFileRoute("/$locale/post/$id")({
	loader: async ({ params, context }) => {
		const [p, seo] = await Promise.all([
			context.queryClient.ensureQueryData(
				postOptions(context.locale, params.id),
			),
			getPublicPageContext(),
		]);
		if (!p) throw notFound();
		return { post: p, seo };
	},
	head: ({ loaderData, params }) =>
		loaderData
			? publicHead(
					loaderData.seo.origin,
					`/${params.locale}/post/${encodeURIComponent(params.id)}`,
					params.locale === "en" ? "en" : "fr",
					loaderData.post.title,
					loaderData.post.description,
				)
			: {},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	pendingComponent: FeedRoutePending,
	errorComponent: FeedRouteError,
	notFoundComponent: RouteNotFound,
	component: Page,
});
function Page() {
	const { locale } = Route.useRouteContext(),
		{ id } = Route.useParams();
	const { data } = useSuspenseQuery(postOptions(locale, id));
	if (!data) throw notFound();
	return (
		<>
			<PostCard post={data} locale={locale} detail />
			<ReportForm key={id} postId={id} locale={locale} />
		</>
	);
}
