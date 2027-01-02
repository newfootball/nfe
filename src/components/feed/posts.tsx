import { useInfiniteQuery } from "@tanstack/react-query";
import {
	type ErrorComponentProps,
	Link,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { useReportError } from "../../lib/error-tracking";
import { feedOptions } from "../../lib/feed";
import type { PublicPost } from "../../lib/feed-contract";
import { feedMessages } from "../../lib/feed-messages";
import { cityMapUrl } from "../../lib/map-link";
import { mediaMessages } from "../../lib/media-messages";
import { type Locale, messages } from "../../lib/messages";
import { Icon } from "../home/icon";
import { BroadcastBug, PostByline } from "../home/stream-post";
import { SocialInteractions } from "../interactions/social-interactions";
import { MediaPlayer } from "../media/media-player";
import { Button } from "../ui/button";
import { ExplorePostRow } from "./explore-results";
export function PostCard({
	post,
	locale,
	detail = false,
}: {
	post: PublicPost;
	locale: Locale;
	detail?: boolean;
}) {
	const [now] = useState(() => Date.now());
	const city = post.author.localisation?.trim();
	return (
		<article data-post-id={post.id} className="border-t pt-3.5 pb-5">
			<PostByline post={post} locale={locale} now={now} />
			<div className="sm:overflow-hidden sm:rounded-md">
				<MediaPlayer
					postId={post.id}
					locale={locale}
					title={post.title}
					bleed
					eager={detail}
				>
					<BroadcastBug post={post} locale={locale} />
				</MediaPlayer>
			</div>
			<div className="px-4 pt-3 sm:px-0">
				<SocialInteractions id={post.id} locale={locale} detail={detail}>
					<h2 className="font-oswald font-semibold leading-tight tracking-wide uppercase text-[17px]">
						<Link to="/$locale/post/$id" params={{ locale, id: post.id }}>
							{post.title}
						</Link>
					</h2>
					{post.description && (
						<p
							className={`mt-1.5 text-sm leading-normal whitespace-pre-wrap text-muted-foreground break-words${detail ? "" : " line-clamp-4"}`}
						>
							{post.description}
						</p>
					)}
				</SocialInteractions>
				{detail && city && (
					<a
						href={cityMapUrl(city)}
						target="_blank"
						rel="noopener noreferrer"
						aria-label={feedMessages[locale].cityOnMap(city)}
						className="inline-flex items-center gap-1.5 max-w-full mt-3 text-xs text-muted-foreground hover:underline hover:text-foreground"
					>
						<Icon name="location" className="shrink-0 size-3.5" />
						<span className="truncate">{city}</span>
					</a>
				)}
			</div>
		</article>
	);
}
export function FeedPending({ locale }: { locale: Locale }) {
	return (
		<p role="status" className="p-6 animate-pulse">
			{messages[locale].loading}
		</p>
	);
}
export function Posts({
	locale,
	authorId,
	heading,
	empty,
	compact = false,
}: {
	locale: Locale;
	authorId?: string;
	heading?: string;
	empty?: ReactNode;
	compact?: boolean;
}) {
	const [now] = useState(() => Date.now());
	const t = feedMessages[locale],
		query = useInfiniteQuery(feedOptions(locale, { authorId }));
	const posts = query.data?.pages.flatMap((p) => p.posts) ?? [];
	return (
		<section
			aria-label={heading ? undefined : t.posts}
			aria-labelledby={heading ? "posts-heading" : undefined}
			className="space-y-5 mt-8"
		>
			{heading ? (
				<h2
					id="posts-heading"
					className="flex items-center gap-2 border-b border-foreground pb-2.5 font-display font-medium tracking-[0.14em] uppercase text-[13px]"
				>
					<Icon name="video" className="size-4" />
					{heading}
				</h2>
			) : (
				<Button asChild variant="outline">
					<Link to="/$locale/publish" params={{ locale }}>
						{mediaMessages[locale].publish}
					</Link>
				</Button>
			)}
			{query.isPending && <FeedPending locale={locale} />}
			{compact ? (
				<div className="-mx-4 sm:mx-0">
					{posts.map((post) => (
						<ExplorePostRow
							key={post.id}
							post={post}
							locale={locale}
							now={now}
							large
						/>
					))}
				</div>
			) : (
				posts.map((post) => (
					<PostCard key={post.id} post={post} locale={locale} />
				))
			)}
			{query.isError && (
				<div role="alert">
					<p>{t.error}</p>
					<Button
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
			{!query.isPending &&
				!query.isError &&
				posts.length === 0 &&
				(empty ?? <p>{t.empty}</p>)}
			{query.hasNextPage && (
				<Button
					disabled={query.isFetchingNextPage}
					onClick={() => query.fetchNextPage()}
				>
					{query.isFetchingNextPage ? messages[locale].loading : t.more}
				</Button>
			)}
			{!query.isPending &&
				!query.isError &&
				posts.length > 0 &&
				!query.hasNextPage && <p role="status">{t.end}</p>}
		</section>
	);
}

function useActiveLocale(): Locale {
	return useRouterState({
		select: (s) => (s.location.pathname.startsWith("/en") ? "en" : "fr"),
	});
}
export function FeedRoutePending() {
	const locale = useActiveLocale();
	return <FeedPending locale={locale} />;
}
export function FeedRouteError({ error }: Partial<ErrorComponentProps>) {
	const locale = useActiveLocale(),
		router = useRouter(),
		t = feedMessages[locale];
	useReportError(error, "feed");
	return (
		<section role="alert" className="space-y-4">
			<h1>{t.error}</h1>
			<Button onClick={() => router.invalidate()}>
				{messages[locale].retry}
			</Button>
		</section>
	);
}
