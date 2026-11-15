import {
	type InfiniteData,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";
import {
	addComment,
	commentsOptions,
	deletePostComment,
	interactionOptions,
	setInteraction,
} from "../../lib/interactions";
import {
	type CommentPage,
	type InteractionChange,
	optimisticInteraction,
} from "../../lib/interactions-contract";
import { interactionMessages } from "../../lib/interactions-messages";
import type { Locale } from "../../lib/messages";
import { Icon } from "../home/icon";
import { Button } from "../ui/button";

type Change =
	| { kind: "like" | "favorite"; active: boolean }
	| { kind: "create"; content: string; requestId: string }
	| { kind: "delete"; commentId: string };
export function SocialInteractions({
	id,
	locale,
	detail = false,
	children,
}: {
	id: string;
	locale: Locale;
	detail?: boolean;
	children?: ReactNode;
}) {
	const client = useQueryClient(),
		t = interactionMessages[locale],
		options = interactionOptions(id),
		query = useQuery(options);
	const [expanded, setExpanded] = useState(false),
		[content, setContent] = useState(""),
		requestId = useRef<string | null>(null);
	const co = commentsOptions(id),
		comments = useInfiniteQuery({ ...co, enabled: expanded });
	const change = useMutation({
		mutationFn: async (v: Change): Promise<InteractionChange> => {
			const r =
				v.kind === "create"
					? await addComment({
							data: { id, content: v.content, requestId: v.requestId },
						})
					: v.kind === "delete"
						? await deletePostComment({ data: { id, commentId: v.commentId } })
						: await setInteraction({ data: { id, ...v } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		onMutate: async (v) => {
			await Promise.all([
				client.cancelQueries({ queryKey: options.queryKey }),
				client.cancelQueries({ queryKey: co.queryKey }),
			]);
			const state = client.getQueryData(options.queryKey),
				priorComments = client.getQueryData(co.queryKey),
				ownerQuery = client
					.getQueryCache()
					.find({ queryKey: options.queryKey, exact: true }),
				commentQuery = client
					.getQueryCache()
					.find({ queryKey: co.queryKey, exact: true });
			if (state) {
				if (v.kind === "like" || v.kind === "favorite")
					client.setQueryData(
						options.queryKey,
						optimisticInteraction(state, v.kind, v.active),
					);
				else
					client.setQueryData(options.queryKey, {
						...state,
						comments: Math.max(
							0,
							state.comments + (v.kind === "create" ? 1 : -1),
						),
					});
				if (v.kind === "delete")
					client.setQueryData<InfiniteData<CommentPage>>(co.queryKey, (old) =>
						old
							? {
									...old,
									pages: old.pages.map((p) => ({
										...p,
										comments: p.comments.filter((c) => c.id !== v.commentId),
									})),
								}
							: old,
					);
				if (v.kind === "create" && state.viewerId)
					client.setQueryData<InfiniteData<CommentPage>>(co.queryKey, (old) =>
						old
							? {
									...old,
									pages: old.pages.map((p, i) =>
										i
											? p
											: {
													...p,
													comments: [
														...p.comments,
														{
															id: `pending-${v.requestId}`,
															content: v.content,
															createdAt: new Date().toISOString(),
															author: { id: state.viewerId ?? "", name: null },
															canDelete: false,
														},
													],
												},
									),
								}
							: old,
					);
			}
			return { state, priorComments, ownerQuery, commentQuery };
		},
		onError: (_e, _v, ctx) => {
			if (
				ctx?.ownerQuery &&
				client
					.getQueryCache()
					.find({ queryKey: options.queryKey, exact: true }) ===
					ctx.ownerQuery &&
				ctx.state
			)
				client.setQueryData(options.queryKey, ctx.state);
			if (
				ctx?.commentQuery &&
				client.getQueryCache().find({ queryKey: co.queryKey, exact: true }) ===
					ctx.commentQuery &&
				ctx.priorComments
			)
				client.setQueryData(co.queryKey, ctx.priorComments);
		},
		onSuccess: (r, v, ctx) => {
			// Object identity survives normal updates, but not clearIdentityCache; also
			// guards an A→B→A switch while a mutation is still in flight.
			if (
				ctx?.ownerQuery &&
				client
					.getQueryCache()
					.find({ queryKey: options.queryKey, exact: true }) ===
					ctx.ownerQuery &&
				ctx.state?.viewerId === r.state.viewerId
			) {
				client.setQueryData(options.queryKey, r.state);
				if (v.kind === "create" && requestId.current === v.requestId) {
					setContent("");
					requestId.current = null;
				}
			}
		},
		onSettled: async () => {
			await Promise.all([
				...["interactions", "feed", "post", "explore"].map((key) =>
					client.invalidateQueries({ queryKey: [key] }),
				),
			]);
		},
	});
	if (query.isPending)
		return (
			<>
				<p
					role="status"
					className="text-[12.5px] text-muted-foreground animate-pulse"
				>
					{t.loading}
				</p>
				{children}
			</>
		);
	if (query.isError)
		return (
			<>
				<div
					role="alert"
					className="flex items-center gap-3 text-[12.5px] text-muted-foreground"
				>
					{t.error}
					<Button variant="outline" size="sm" onClick={() => query.refetch()}>
						{t.retry}
					</Button>
				</div>
				{children}
			</>
		);
	const s = query.data,
		action =
			"inline-flex items-center gap-1.5 transition-colors hover:text-foreground disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-primary";
	const list = comments.data?.pages.flatMap((p) => p.comments) ?? [];
	return (
		<section aria-label={t.comments} data-testid="social-interactions">
			<p data-testid="interaction-counts" className="sr-only">
				{t.like}: {s.likes} · {t.comments}: {s.comments}
			</p>
			<div className="flex items-center gap-5 text-[12.5px] text-muted-foreground tabular-nums">
				{s.viewerId ? (
					<button
						type="button"
						aria-pressed={s.liked}
						aria-label={s.liked ? t.unlike : t.like}
						disabled={change.isPending}
						onClick={() => change.mutate({ kind: "like", active: !s.liked })}
						className={action}
					>
						<Icon
							name="heart"
							className={`size-[19px] ${s.liked ? "fill-primary text-amber" : ""}`}
						/>
						<span aria-hidden="true">{s.likes}</span>
					</button>
				) : (
					<span className={action}>
						<Icon name="heart" className="size-[19px]" />
						<span aria-hidden="true">{s.likes}</span>
					</span>
				)}
				<button
					type="button"
					aria-expanded={expanded}
					aria-label={t.comments}
					onClick={() => setExpanded(!expanded)}
					className={`${action}${expanded ? " text-foreground" : ""}`}
				>
					<Icon name="comment" className="size-[19px]" />
					<span aria-hidden="true">{s.comments}</span>
				</button>
				<button
					type="button"
					aria-label={t.share}
					onClick={() => {
						const url = `${window.location.origin}/${locale}/post/${id}`;
						if (navigator.share) void navigator.share({ url }).catch(() => {});
						else void navigator.clipboard?.writeText(url).catch(() => {});
					}}
					className={action}
				>
					<Icon name="share" className="size-[19px]" />
				</button>
				<span className="ml-auto flex items-center gap-4">
					{s.viewerId ? (
						<>
							{detail && (
								<Link
									to="/$locale/profile/favorites"
									params={{ locale }}
									className="text-[11.5px] underline-offset-4 hover:text-foreground hover:underline"
								>
									{t.favorites}
								</Link>
							)}
							<button
								type="button"
								aria-pressed={s.favorited}
								aria-label={s.favorited ? t.unfavorite : t.favorite}
								disabled={change.isPending}
								onClick={() =>
									change.mutate({ kind: "favorite", active: !s.favorited })
								}
								className={action}
							>
								<Icon
									name="save"
									className={`size-[19px] ${s.favorited ? "fill-primary text-amber" : ""}`}
								/>
							</button>
						</>
					) : (
						<Link
							to="/$locale/sign-in"
							params={{ locale }}
							search={{ returnTo: `/${locale}/post/${id}` }}
							className="text-[11.5px] underline-offset-4 hover:text-foreground hover:underline"
						>
							{t.signIn}
						</Link>
					)}
				</span>
			</div>
			<div className="mt-2.5">{children}</div>
			{expanded && (
				<div className="mt-4 border-t pt-3 text-sm">
					{comments.isPending && (
						<p role="status" className="text-muted-foreground">
							{t.loading}
						</p>
					)}
					{comments.isError && (
						<p role="alert" className="flex items-center gap-3">
							{t.error}{" "}
							<Button
								variant="outline"
								size="sm"
								onClick={() => comments.refetch()}
							>
								{t.retry}
							</Button>
						</p>
					)}
					{list.length > 0 && (
						<ul className="divide-y">
							{list.map((c) => (
								<li key={c.id}>
									<article
										data-comment-id={c.id}
										className="flex items-start gap-3 py-2.5"
									>
										<div className="min-w-0 flex-1">
											<p className="text-[13px] font-semibold">
												{c.author.name ?? t.anonymous}
											</p>
											<p className="whitespace-pre-wrap break-words text-muted-foreground">
												{c.content}
											</p>
										</div>
										{c.canDelete && (
											<Button
												variant="ghost"
												size="sm"
												disabled={change.isPending}
												onClick={() =>
													change.mutate({ kind: "delete", commentId: c.id })
												}
												className="text-muted-foreground"
											>
												{t.delete}
											</Button>
										)}
									</article>
								</li>
							))}
						</ul>
					)}
					{comments.hasNextPage && (
						<Button
							variant="ghost"
							size="sm"
							disabled={comments.isFetchingNextPage}
							onClick={() => comments.fetchNextPage()}
							className="-ml-3"
						>
							{t.more}
						</Button>
					)}
					{s.viewerId && (
						<form
							onSubmit={(e) => {
								e.preventDefault();
								const token = requestId.current ?? crypto.randomUUID();
								requestId.current = token;
								change.mutate({ kind: "create", content, requestId: token });
							}}
							className="mt-3 flex flex-col gap-2"
						>
							<label className="sr-only" htmlFor={`comment-${id}`}>
								{t.content}
							</label>
							<textarea
								id={`comment-${id}`}
								required
								maxLength={1000}
								rows={2}
								placeholder={t.content}
								value={content}
								onChange={(e) => {
									setContent(e.target.value);
									requestId.current = null;
								}}
								className="block w-full resize-y rounded-md border bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary"
							/>
							<Button
								type="submit"
								size="sm"
								disabled={change.isPending || !content.trim()}
								className="self-end"
							>
								{change.isPending ? t.sending : t.comment}
							</Button>
						</form>
					)}
				</div>
			)}
			{change.isError && (
				<p role="alert" className="mt-2 text-[12.5px] text-muted-foreground">
					{t.error}
				</p>
			)}
			{change.isSuccess && (
				<p role="status" className="sr-only">
					{t.updated}
				</p>
			)}
		</section>
	);
}
