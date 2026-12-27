import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import { useResumeIntent, useSignInFor } from "../../lib/auth-intent-hooks";
import type { PublicPost } from "../../lib/feed-contract";
import { interactionOptions, setInteraction } from "../../lib/interactions";
import { optimisticInteraction } from "../../lib/interactions-contract";
import { interactionMessages } from "../../lib/interactions-messages";
import type { Locale } from "../../lib/messages";
import { pop } from "../../lib/motion";
import { commentHash } from "../interactions/comment-hash";
import { ShareButton } from "../interactions/share-button";
import { Icon } from "./icon";

type Toggle = { kind: "like" | "favorite"; active: boolean };
// Compact like / comment / save row; counts start from the feed snapshot.
export function ActionBar({
	post,
	locale,
}: {
	post: PublicPost;
	locale: Locale;
}) {
	const t = interactionMessages[locale],
		client = useQueryClient(),
		signInFor = useSignInFor(locale),
		bar = useRef<HTMLDivElement>(null),
		postPath = `/${locale}/post/${post.id}`,
		options = interactionOptions(post.id),
		state = useQuery(options).data;
	const toggle = useMutation({
		mutationFn: async (v: Toggle) => {
			const r = await setInteraction({ data: { id: post.id, ...v } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		onMutate: async (v) => {
			await client.cancelQueries({ queryKey: options.queryKey });
			const prior = client.getQueryData(options.queryKey);
			if (prior)
				client.setQueryData(
					options.queryKey,
					optimisticInteraction(prior, v.kind, v.active),
				);
			return { prior };
		},
		onError: (_e, _v, ctx) => {
			if (ctx?.prior) client.setQueryData(options.queryKey, ctx.prior);
		},
		onSuccess: (r) => client.setQueryData(options.queryKey, r.state),
	});
	const signedOut = state ? !state.viewerId : false;
	const act = (kind: Toggle["kind"], active: boolean) =>
		signedOut
			? signInFor(kind, post.id, postPath)
			: toggle.mutate({ kind, active });
	const liked = state?.liked ?? false,
		saved = state?.favorited ?? false;
	const resume = (kind: Toggle["kind"], active: boolean) => () => {
		bar.current?.scrollIntoView({ block: "center" });
		if (!active) toggle.mutate({ kind, active: true });
	};
	useResumeIntent(
		locale,
		"like",
		post.id,
		Boolean(state?.viewerId),
		resume("like", liked),
	);
	useResumeIntent(
		locale,
		"favorite",
		post.id,
		Boolean(state?.viewerId),
		resume("favorite", saved),
	);
	const base =
		"inline-flex items-center gap-1.5 transition-colors hover:text-foreground disabled:opacity-60";
	return (
		<div
			ref={bar}
			className="flex items-center gap-5 text-[12.5px] text-muted-foreground tabular-nums"
		>
			<button
				type="button"
				aria-pressed={liked}
				aria-label={liked ? t.unlike : t.like}
				disabled={!state || toggle.isPending}
				onClick={(event) => {
					if (!liked) pop(event.currentTarget.querySelector("svg"));
					act("like", !liked);
				}}
				className={base}
			>
				<Icon
					name="heart"
					className={`size-[19px] ${liked ? "fill-primary text-amber" : ""}`}
				/>
				{state?.likes ?? post._count.likes}
			</button>
			{signedOut ? (
				<button
					type="button"
					aria-label={t.comments}
					onClick={() => signInFor("comment", post.id, postPath, false)}
					className={base}
				>
					<Icon name="comment" className="size-[19px]" />
					{state?.comments ?? post._count.comments}
				</button>
			) : (
				<Link
					to="/$locale/post/$id"
					params={{ locale, id: post.id }}
					hash={commentHash(post.id)}
					hashScrollIntoView={false}
					aria-label={t.comments}
					className={base}
				>
					<Icon name="comment" className="size-[19px]" />
					{state?.comments ?? post._count.comments}
				</Link>
			)}
			<ShareButton
				path={`/${locale}/post/${post.id}`}
				title={post.title}
				locale={locale}
				className={base}
			/>
			<button
				type="button"
				aria-pressed={saved}
				aria-label={saved ? t.unfavorite : t.favorite}
				disabled={!state || toggle.isPending}
				onClick={() => act("favorite", !saved)}
				className={`${base} ml-auto`}
			>
				<Icon
					name="save"
					className={`size-[19px] ${saved ? "fill-primary text-amber" : ""}`}
				/>
			</button>
		</div>
	);
}
