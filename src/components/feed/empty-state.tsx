import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { exploreOptions } from "../../lib/feed";
import {
	type EmptyAction,
	emptyActions,
	emptyHint,
} from "../../lib/feed-empty";
import { feedMessages } from "../../lib/feed-messages";
import type { Locale } from "../../lib/messages";
import { Icon, type IconName } from "../home/icon";
import { SectionHead } from "../home/section-head";
import { buttonVariants } from "../ui/button";
import { ExploreFollowRow, ExplorePostRow } from "./explore-results";

function ActionLink({
	action,
	locale,
	tab,
	primary,
}: {
	action: EmptyAction;
	locale: Locale;
	tab: "top" | "users" | "posts";
	primary: boolean;
}) {
	const t = feedMessages[locale],
		className = buttonVariants({ variant: primary ? "default" : "outline" });
	switch (action) {
		case "publish":
			return (
				<Link to="/$locale/publish" params={{ locale }} className={className}>
					<Icon name="video" />
					{t.ctaPublish}
				</Link>
			);
		case "profile":
			return (
				<Link
					to="/$locale/profile/edit-user"
					params={{ locale }}
					className={className}
				>
					<Icon name="edit" />
					{t.ctaProfile}
				</Link>
			);
		case "join":
			return (
				<Link
					to="/$locale/sign-up"
					params={{ locale }}
					search={{ returnTo: `/${locale}` }}
					className={className}
				>
					{t.ctaJoin}
				</Link>
			);
		case "explore":
			return (
				<Link to="/$locale/explore" params={{ locale }} className={className}>
					<Icon name="search" />
					{t.ctaExplore}
				</Link>
			);
		case "clear":
			return (
				<Link
					to="/$locale/explore"
					params={{ locale }}
					search={{ tab }}
					className={className}
				>
					<Icon name="close" />
					{t.ctaClear}
				</Link>
			);
	}
}

export function EmptyState({
	locale,
	icon,
	title,
	hint,
	actions,
	tab = "top",
}: {
	locale: Locale;
	icon: IconName;
	title: string;
	hint?: string;
	actions: EmptyAction[];
	tab?: "top" | "users" | "posts";
}) {
	return (
		<div className="flex flex-col items-center justify-center gap-3 px-4 py-14 text-center text-muted-foreground">
			<Icon name={icon} className="size-10" />
			<p className="text-sm">{title}</p>
			{hint && <p className="max-w-sm text-[13px]">{hint}</p>}
			{actions.length > 0 && (
				<div className="flex flex-wrap justify-center gap-2 mt-2">
					{actions.map((action) => (
						<ActionLink
							key={action}
							action={action}
							locale={locale}
							tab={tab}
							primary={action !== "clear" && action !== "explore"}
						/>
					))}
				</div>
			)}
		</div>
	);
}

// Reuses the public explore read (hidden accounts excluded server-side); each half renders only with rows.
export function Discover({
	locale,
	people = true,
	posts = true,
}: {
	locale: Locale;
	people?: boolean;
	posts?: boolean;
}) {
	const t = feedMessages[locale],
		query = useInfiniteQuery(exploreOptions(locale, { q: "", tab: "top" }));
	const first = query.data?.pages[0],
		users = people ? (first?.users ?? []).slice(0, 5) : [],
		latest = posts ? (first?.posts ?? []).slice(0, 4) : [],
		now = query.dataUpdatedAt;
	if (!users.length && !latest.length) return null;
	return (
		<div data-testid="empty-discover" className="text-left">
			{users.length > 0 && (
				<section aria-labelledby="discover-people">
					<SectionHead id="discover-people" title={t.discoverPeople} />
					<div className="divide-y divide-hair border-y border-hair">
						{users.map((user) => (
							<ExploreFollowRow key={user.id} user={user} locale={locale} />
						))}
					</div>
				</section>
			)}
			{latest.length > 0 && (
				<section aria-labelledby="discover-posts">
					<SectionHead id="discover-posts" title={t.discoverPosts} />
					<div className="divide-y divide-hair border-y border-hair">
						{latest.map((post) => (
							<ExplorePostRow
								key={post.id}
								post={post}
								locale={locale}
								now={now}
							/>
						))}
					</div>
				</section>
			)}
		</div>
	);
}

export function ExploreEmpty({
	locale,
	tab,
	signedIn,
	filtered,
}: {
	locale: Locale;
	tab: "top" | "users" | "posts";
	signedIn: boolean | null;
	filtered: boolean;
}) {
	const t = feedMessages[locale],
		hint = emptyHint({ surface: tab, signedIn, filtered });
	return (
		<>
			<EmptyState
				locale={locale}
				icon={tab === "users" ? "user" : "search"}
				title={t.empty}
				hint={
					hint === "people"
						? t.emptyPeople
						: hint === "posts"
							? t.emptyPosts
							: undefined
				}
				tab={tab}
				actions={emptyActions({ surface: tab, signedIn, filtered })}
			/>
			{(filtered || tab !== "top") && <Discover locale={locale} />}
		</>
	);
}
