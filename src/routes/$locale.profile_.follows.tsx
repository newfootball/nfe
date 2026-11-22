import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { FollowRow } from "../components/follow/follow-row";
import { Button } from "../components/ui/button";
import { getSession } from "../lib/auth";
import { feedMessages } from "../lib/feed-messages";
import { ownFollowsOptions } from "../lib/follow";
import { followMessages } from "../lib/follow-messages";
import { messages } from "../lib/messages";
import { titleHead } from "../lib/page-title";

export const Route = createFileRoute("/$locale/profile_/follows")({
	validateSearch: (
		s: Record<string, unknown>,
	): { direction: "following" | "followers" } => ({
		direction: s.direction === "followers" ? "followers" : "following",
	}),
	beforeLoad: async ({ params }) => {
		const r = await getSession();
		if (!r.ok || !r.value)
			throw redirect({
				to: "/$locale/sign-in",
				params: { locale: params.locale },
				search: { returnTo: `/${params.locale}/profile/follows` },
			});
	},
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) =>
		context.queryClient.ensureInfiniteQueryData(
			ownFollowsOptions(deps.direction),
		),
	staleTime: 0,
	gcTime: 0,
	head: ({ match, params }) => titleHead(match, params.locale, "follows"),
	component: Page,
});
function Page() {
	const { locale } = Route.useRouteContext(),
		{ direction } = Route.useSearch();
	const t = followMessages[locale],
		query = useInfiniteQuery(ownFollowsOptions(direction));
	const profiles = query.data?.pages.flatMap((p) => p.profiles) ?? [];
	return (
		<section className="space-y-5">
			<h1 className="text-2xl font-bold">{t.lists}</h1>
			<nav aria-label={t.lists} className="flex gap-6 border-b border-hair">
				{(["following", "followers"] as const).map((d) => (
					<Link
						key={d}
						to="/$locale/profile/follows"
						params={{ locale }}
						search={{ direction: d }}
						activeOptions={{ exact: true, includeSearch: true }}
						aria-current={direction === d ? "page" : undefined}
						className="relative border-b-2 border-transparent py-2.5 font-label uppercase tracking-[0.16em] text-[12px] text-muted-foreground transition-colors -mb-px aria-[current=page]:border-primary hover:text-foreground aria-[current=page]:text-foreground"
					>
						{t[d]}
					</Link>
				))}
			</nav>
			{query.isPending && (
				<p role="status" className="text-[13px] text-muted-foreground">
					{messages[locale].loading}
				</p>
			)}
			{query.isError && (
				<p role="alert" className="flex items-center gap-3 text-[13px]">
					{t.error}
					<Button size="sm" variant="outline" onClick={() => query.refetch()}>
						{messages[locale].retry}
					</Button>
				</p>
			)}
			{profiles.length > 0 && (
				<ul className="divide-y divide-hair">
					{profiles.map((p) => (
						<li key={p.id} data-follow-id={p.id}>
							<FollowRow
								profile={p}
								locale={locale}
								fallbackName={feedMessages[locale].profile}
							/>
						</li>
					))}
				</ul>
			)}
			{query.isSuccess && profiles.length === 0 && (
				<p className="py-6 text-center text-[13px] text-muted-foreground">
					{direction === "following" ? t.emptyFollowing : t.emptyFollowers}
				</p>
			)}
			{query.hasNextPage && (
				<Button
					variant="outline"
					disabled={query.isFetchingNextPage}
					onClick={() => query.fetchNextPage()}
				>
					{t.more}
				</Button>
			)}
		</section>
	);
}
