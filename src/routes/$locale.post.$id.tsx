import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import {
	FeedRouteError,
	FeedRoutePending,
	PostCard,
} from "../components/feed/posts";
import { Icon } from "../components/home/icon";
import {
	ReportForm,
	reportSessionOptions,
} from "../components/moderation/report-form";
import { RouteNotFound } from "../components/route-states";
import { Button } from "../components/ui/button";
import { postOptions } from "../lib/feed";
import { postMediaPath } from "../lib/media-contract";
import { pageTitleMessages } from "../lib/page-title-messages";
import { postTextMessages } from "../lib/post-text-messages";
import { getLocalePageContext } from "../lib/public-pages";
import { publicHead, videoJsonLd } from "../lib/seo";
export const Route = createFileRoute("/$locale/post/$id")({
	loader: async ({ params, context }) => {
		const [p, seo] = await Promise.all([
			context.queryClient.ensureQueryData(
				postOptions(context.locale, params.id),
			),
			getLocalePageContext({ data: { locale: context.locale } }),
		]);
		if (!p) throw notFound();
		return { post: p, seo };
	},
	head: ({ loaderData }) => {
		if (!loaderData) return {};
		const { post, seo } = loaderData;
		const title = post.title || pageTitleMessages[seo.locale].post;
		const path = `/${seo.locale}/post/${encodeURIComponent(post.id)}`;
		return publicHead(
			seo.origin,
			path,
			seo.locale,
			title,
			post.description || title,
			{
				type: "video.other",
				image: { url: post.mediaPreview, alt: post.title, large: true },
				jsonLd: [
					videoJsonLd(
						seo.origin,
						path,
						seo.locale,
						post,
						postMediaPath(post.id, "video"),
					),
				],
			},
		);
	},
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
	const viewer = useQuery(reportSessionOptions()).data;
	if (!data) throw notFound();
	return (
		<>
			<PostCard post={data} locale={locale} detail />
			{viewer?.id === data.author.id ? (
				<Button asChild variant="outline" size="sm" className="mt-6">
					<Link to="/$locale/post/$id/edit" params={{ locale, id }}>
						<Icon name="edit" />
						{postTextMessages[locale].editPost}
					</Link>
				</Button>
			) : (
				<ReportForm key={id} target={{ type: "POST", id }} locale={locale} />
			)}
		</>
	);
}
