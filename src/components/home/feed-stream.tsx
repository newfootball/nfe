import { useInfiniteQuery } from "@tanstack/react-query";
import { feedOptions } from "../../lib/feed";
import { feedMessages } from "../../lib/feed-messages";
import { homeMessages } from "../../lib/home-messages";
import { type Locale, messages } from "../../lib/messages";
import { Button } from "../ui/button";
import { SectionHead } from "./section-head";
import { StreamPost } from "./stream-post";

export function FeedStream({
	locale,
	now,
	canPin,
}: {
	locale: Locale;
	now: number;
	canPin: boolean;
}) {
	const t = feedMessages[locale],
		h = homeMessages[locale],
		query = useInfiniteQuery(feedOptions(locale));
	const posts = query.data?.pages.flatMap((p) => p.posts) ?? [];
	return (
		<section aria-labelledby="feed-title">
			<SectionHead id="feed-title" title={h.feed} />
			{query.isPending && (
				<p
					role="status"
					className="border-t px-4 py-6 text-sm animate-pulse sm:px-0"
				>
					{messages[locale].loading}
				</p>
			)}
			{posts.map((post) => (
				<StreamPost
					key={post.id}
					post={post}
					locale={locale}
					now={now}
					canPin={canPin}
				/>
			))}
			<div className="flex flex-col items-start gap-3 border-t px-4 py-5 text-sm text-muted-foreground sm:px-0">
				{query.isError && (
					<div role="alert" className="flex items-center gap-3">
						{t.error}
						<Button
							variant="outline"
							size="sm"
							onClick={() =>
								query.isFetchNextPageError
									? query.fetchNextPage()
									: query.refetch()
							}
						>
							{messages[locale].retry}
						</Button>
					</div>
				)}
				{!query.isPending && !query.isError && posts.length === 0 && (
					<p>{t.empty}</p>
				)}
				{query.hasNextPage && (
					<Button
						variant="outline"
						disabled={query.isFetchingNextPage}
						onClick={() => query.fetchNextPage()}
					>
						{query.isFetchingNextPage ? messages[locale].loading : t.more}
					</Button>
				)}
				{!query.isPending &&
					!query.isError &&
					posts.length > 0 &&
					!query.hasNextPage && (
						<p
							role="status"
							className="font-label tracking-[0.16em] uppercase text-[11.5px]"
						>
							{t.end}
						</p>
					)}
			</div>
		</section>
	);
}
