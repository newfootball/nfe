import {
	type InfiniteData,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useResumeIntent, useSignInFor } from "../../lib/auth-intent-hooks";
import {
	addComment,
	commentsOptions,
	deletePostComment,
	interactionOptions,
	setInteraction,
} from "../../lib/interactions";
import {
	type CommentPage,
	commentAge,
	commentFullDate,
	type InteractionChange,
	optimisticInteraction,
} from "../../lib/interactions-contract";
import { interactionMessages } from "../../lib/interactions-messages";
import { type Locale, messages } from "../../lib/messages";
import { pop } from "../../lib/motion";
import { Icon } from "../home/icon";
import { Jersey } from "../home/jersey";
import { ReportForm } from "../moderation/report-form";
import { Button } from "../ui/button";
import { commentHash } from "./comment-hash";
import { ShareButton } from "./share-button";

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
	const [expanded, setExpanded] = useState(detail),
		[now] = useState(() => Date.now()),
		[content, setContent] = useState(""),
		requestId = useRef<string | null>(null),
		composer = useRef<HTMLTextAreaElement>(null),
		signInFor = useSignInFor(locale),
		postPath = `/${locale}/post/${id}`;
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
															author: {
																id: state.viewerId ?? "",
																name: null,
																image: null,
															},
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
	const viewer = Boolean(query.data?.viewerId);
	const resume = (kind: "like" | "favorite") => () => {
		const active = kind === "like" ? query.data?.liked : query.data?.favorited;
		if (!active) change.mutate({ kind, active: true });
	};
	useResumeIntent(locale, "like", id, viewer, resume("like"));
	useResumeIntent(locale, "favorite", id, viewer, resume("favorite"));
	const compose = () => {
		composer.current?.scrollIntoView({ block: "center" });
		composer.current?.focus();
	};
	useResumeIntent(locale, "comment", id, viewer, () => {
		setExpanded(true);
		requestAnimationFrame(compose);
	});
	const asked = useLocation({
		select: (location) => detail && location.hash === commentHash(id),
	});
	const writing = useRef(compose);
	writing.current = compose;
	useEffect(() => {
		if (asked && viewer) writing.current();
	}, [asked, viewer]);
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
						{messages[locale].retry}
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
						onClick={(event) => {
							if (!s.liked) pop(event.currentTarget.querySelector("svg"));
							change.mutate({ kind: "like", active: !s.liked });
						}}
						className={action}
					>
						<Icon
							name="heart"
							className={`size-[19px] ${s.liked ? "fill-primary text-amber" : ""}`}
						/>
						<span aria-hidden="true">{s.likes}</span>
					</button>
				) : (
					<button
						type="button"
						aria-label={t.like}
						onClick={() => signInFor("like", id, postPath)}
						className={action}
					>
						<Icon name="heart" className="size-[19px]" />
						<span aria-hidden="true">{s.likes}</span>
					</button>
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
				<ShareButton
					path={`/${locale}/post/${id}`}
					locale={locale}
					className={action}
				/>
				<span className="flex items-center gap-4 ml-auto">
					{s.viewerId ? (
						<>
							{detail && (
								<Link
									to="/$locale/profile/favorites"
									params={{ locale }}
									className="text-[11.5px] underline-offset-4 hover:underline hover:text-foreground"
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
						<button
							type="button"
							aria-label={t.favorite}
							onClick={() => signInFor("favorite", id, postPath)}
							className={action}
						>
							<Icon name="save" className="size-[19px]" />
						</button>
					)}
				</span>
			</div>
			<div className="mt-2.5">{children}</div>
			{expanded && (
				<div className="border-t mt-4 pt-3 text-sm">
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
								{messages[locale].retry}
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
										<Jersey
											number={null}
											name={c.author.name}
											image={c.author.image}
											size={32}
										/>
										<div className="flex-1 min-w-0">
											<p className="flex items-baseline gap-2 text-[13px]">
												{c.author.name ? (
													<Link
														to="/$locale/user/$id"
														params={{ locale, id: c.author.id }}
														className="truncate font-semibold underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary hover:underline"
													>
														{c.author.name}
													</Link>
												) : (
													<span className="truncate font-semibold">
														{t.anonymous}
													</span>
												)}
												<time
													dateTime={c.createdAt}
													title={commentFullDate(c.createdAt, locale)}
													suppressHydrationWarning
													className="shrink-0 text-[11.5px] text-muted-foreground/70 tabular-nums"
												>
													{commentAge(c.createdAt, locale, now)}
												</time>
											</p>
											<p className="whitespace-pre-wrap text-muted-foreground break-words">
												{c.content}
											</p>
											{s.viewerId &&
												c.author.id !== s.viewerId &&
												!c.id.startsWith("pending-") && (
													<ReportForm
														compact
														locale={locale}
														target={{ type: "COMMENT", id: c.id }}
													/>
												)}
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
							className="flex flex-col gap-2 mt-3"
						>
							<label className="sr-only" htmlFor={commentHash(id)}>
								{t.content}
							</label>
							<textarea
								ref={composer}
								id={commentHash(id)}
								required
								maxLength={1000}
								rows={2}
								placeholder={t.content}
								value={content}
								onChange={(e) => {
									setContent(e.target.value);
									requestId.current = null;
								}}
								className="block w-full rounded-md border px-3 py-2 text-sm bg-transparent resize-y focus-visible:outline-2 focus-visible:outline-primary placeholder:text-muted-foreground"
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
					{!s.viewerId && (
						<button
							type="button"
							onClick={() => signInFor("comment", id, postPath)}
							className="block w-full rounded-md border mt-3 px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary hover:text-foreground"
						>
							{t.writeComment}
						</button>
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
