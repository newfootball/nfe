import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { ExploreUser, PublicPost } from "../../lib/feed-contract";
import { feedMessages } from "../../lib/feed-messages";
import { ago } from "../../lib/home-contract";
import { homeMessages } from "../../lib/home-messages";
import type { Locale } from "../../lib/messages";
import { profileMessages } from "../../lib/profile-messages";
import { FollowToggle } from "../follow/follow-toggle";
import { Icon } from "../home/icon";
import { Jersey } from "../home/jersey";
import { authorRole } from "../home/stream-post";
import { Thumb } from "../home/thumb";

const count = (locale: Locale, value: number) =>
	new Intl.NumberFormat(locale, { notation: "compact" }).format(value);

function Stat({ value, label }: { value: string; label: string }) {
	return (
		<span className="flex flex-col items-end leading-none">
			<b className="font-display font-normal text-[17px] tabular-nums">
				{value}
			</b>
			<small className="mt-1 font-label uppercase tracking-[0.16em] text-[10px] text-muted-foreground">
				{label}
			</small>
		</span>
	);
}

export function ExploreUserRow({
	user,
	locale,
	action,
}: {
	user: ExploreUser;
	locale: Locale;
	action?: ReactNode;
}) {
	const t = feedMessages[locale],
		types = profileMessages[locale].types as Record<string, string>;
	const by = authorRole(user, locale) || types[user.userType] || "";
	return (
		<article className="flex items-center gap-2">
			<Link
				to="/$locale/user/$id"
				params={{ locale, id: user.id }}
				className="flex flex-1 items-center gap-3 min-w-0 px-4 py-3 transition-colors sm:rounded-sm sm:px-2 sm:-mx-2 hover:bg-muted/40"
			>
				<Jersey
					number={user.jerseyNumber}
					name={user.name}
					image={user.image}
					size={40}
				/>
				<span className="flex-1 min-w-0">
					<span className="block truncate font-semibold text-[14px]">
						{user.name ?? t.profile}
					</span>
					{by && (
						<small className="block truncate text-[12px] text-muted-foreground">
							{by}
						</small>
					)}
				</span>
				<span className="flex shrink-0 gap-5">
					<Stat value={count(locale, user._count.posts)} label={t.posts} />
					<Stat
						value={count(locale, user._count.followeds)}
						label={t.followers}
					/>
				</span>
			</Link>
			{action}
		</article>
	);
}

export function ExploreFollowRow({
	user,
	locale,
}: {
	user: ExploreUser;
	locale: Locale;
}) {
	return (
		<ExploreUserRow
			user={user}
			locale={locale}
			action={
				<FollowToggle
					id={user.id}
					name={user.name ?? feedMessages[locale].profile}
					locale={locale}
					compact
					className="mr-4 sm:mr-0 sm:ml-4"
				/>
			}
		/>
	);
}

export function ExplorePostRow({
	post,
	locale,
	now,
	large = false,
}: {
	post: PublicPost;
	locale: Locale;
	now: number;
	large?: boolean;
}) {
	const t = feedMessages[locale],
		h = homeMessages[locale],
		at = post.publishedAt ?? post.createdAt;
	return (
		<article data-post-id={post.id}>
			<Link
				to="/$locale/post/$id"
				params={{ locale, id: post.id }}
				className="flex gap-3 px-4 py-3 transition-colors group sm:rounded-sm sm:px-2 sm:-mx-2 hover:bg-muted/40"
			>
				<span
					className={`overflow-hidden shrink-0 rounded-sm pitch ${large ? "w-[45%] max-w-64 aspect-video" : "w-28 aspect-16/10"}`}
				>
					<Thumb
						src={post.mediaPreview}
						width={large ? 640 : 360}
						lazy
						className="object-cover size-full transition-transform duration-700 group-hover:scale-104"
					/>
				</span>
				<span className="flex flex-col flex-1 min-w-0">
					<b
						className={
							large
								? "line-clamp-3 font-oswald font-semibold leading-tight tracking-wide uppercase text-[15px]"
								: "line-clamp-2 leading-tight font-medium text-[14px]"
						}
					>
						{post.title}
					</b>
					{post.match && (
						<small className="flex items-baseline gap-1.5 mt-1 text-[11.5px] text-muted-foreground">
							<span className="font-display text-[13px] text-foreground tabular-nums">
								{post.match.scoreFor}–{post.match.scoreAgainst}
							</span>
							<span className="truncate">{h.against(post.match.opponent)}</span>
							{post.match.minute !== null && (
								<span className="tabular-nums">· {post.match.minute}'</span>
							)}
						</small>
					)}
					<small className="block mt-0.5 truncate text-[12px] text-muted-foreground">
						{post.author.name ?? t.profile} ·{" "}
						<time dateTime={at}>{ago(at, locale, now)}</time>
					</small>
					<small className="flex items-center gap-3 mt-auto pt-1.5 text-[11.5px] text-muted-foreground tabular-nums">
						<span className="flex items-center gap-1">
							<Icon name="heart" className="size-3.5" />
							<span className="sr-only">{t.likes}</span>
							{count(locale, post._count.likes)}
						</span>
						<span className="flex items-center gap-1">
							<Icon name="comment" className="size-3.5" />
							<span className="sr-only">{t.comments}</span>
							{count(locale, post._count.comments)}
						</span>
					</small>
				</span>
			</Link>
		</article>
	);
}
