import {
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ago } from "../../lib/home-contract";
import { messages as common, type Locale } from "../../lib/messages";
import {
	clearConversation,
	conversationsOptions,
	messageHistoryOptions,
	messagePeersOptions,
} from "../../lib/messaging";
import type { Conversation } from "../../lib/messaging-contract";
import { messagingMessages } from "../../lib/messaging-messages";
import { Icon } from "../home/icon";
import { Jersey } from "../home/jersey";
import { Button, buttonVariants } from "../ui/button";
import { DeleteConfirm } from "./delete-confirm";
import {
	errorText,
	Failure,
	field,
	kicker,
	PageHead,
	Status,
} from "./messaging-ui";

function ConversationRow({
	conversation: c,
	ownerId,
	locale,
	now,
}: {
	conversation: Conversation;
	ownerId: string;
	locale: Locale;
	now: number;
}) {
	const t = messagingMessages[locale],
		unread = c.unread > 0,
		mine = c.latest.fromUserId === ownerId,
		client = useQueryClient(),
		[confirming, setConfirming] = useState(false);
	return (
		<li className="relative flex flex-wrap items-center gap-3 py-3.5 pl-3">
			{unread && (
				<span className="absolute top-3 bottom-3 left-0 w-0.5 rounded-full bg-primary" />
			)}
			<Jersey number={null} name={c.peer.name} image={c.peer.image} size={40} />
			<div className="flex-1 min-w-0">
				<div className="flex items-baseline justify-between gap-3">
					<Link
						to="/$locale/messages/$id"
						params={{ locale, id: c.peer.id }}
						className={`truncate text-sm after:absolute after:inset-0 ${unread ? "font-semibold" : "font-medium"}`}
					>
						{c.peer.name ?? c.peer.id}
					</Link>
					<time
						dateTime={c.latest.createdAt}
						className={`shrink-0 text-[11px] tabular-nums ${unread ? "text-amber-600" : "text-muted-foreground"}`}
					>
						{ago(c.latest.createdAt, locale, now)}
					</time>
				</div>
				<div className="flex items-center justify-between gap-3 mt-0.5">
					<p
						className={`truncate text-[13px] ${unread ? "text-foreground" : "text-muted-foreground"}`}
					>
						{mine && `${t.you} : `}
						{c.latest.content || t.image}
					</p>
					{unread && (
						<span className="shrink-0 rounded-full px-2 py-0.5 font-semibold bg-primary text-[11px] text-primary-foreground tabular-nums">
							<span aria-hidden="true">{c.unread}</span>
							<span className="sr-only">{t.unreadCount(c.unread)}</span>
						</span>
					)}
				</div>
			</div>
			<Button
				variant="ghost"
				size="icon"
				className="relative z-10 size-11 text-muted-foreground"
				aria-label={t.removeConversation(c.peer.name ?? c.peer.id)}
				aria-expanded={confirming}
				onClick={() => setConfirming(!confirming)}
			>
				<Icon name="trash" />
			</Button>
			{confirming && (
				<DeleteConfirm
					className="relative z-10 basis-full"
					ownerId={ownerId}
					locale={locale}
					prompt={t.removeConversationConfirm}
					run={() =>
						clearConversation({
							data: { peerId: c.peer.id, through: c.latest.createdAt },
						})
					}
					onDeleted={() =>
						client.removeQueries({
							queryKey: messageHistoryOptions(ownerId, c.peer.id).queryKey,
						})
					}
					onClose={() => setConfirming(false)}
				/>
			)}
		</li>
	);
}
export function ConversationList({
	ownerId,
	locale,
}: {
	ownerId: string;
	locale: Locale;
}) {
	const [q, setQ] = useState("");
	const t = messagingMessages[locale],
		list = useInfiniteQuery(conversationsOptions(ownerId)),
		search = useQuery(messagePeersOptions(ownerId, q)),
		searching = q.trim().length >= 2,
		conversations = list.data?.pages.flatMap((p) => p.conversations) ?? [],
		now = Date.now();
	// A page can hold only hidden conversations: keep going until one shows.
	const { hasNextPage, isFetching, isError, fetchNextPage } = list,
		skipPage = !!list.data && !conversations.length && hasNextPage && !isError;
	useEffect(() => {
		if (skipPage && !isFetching) void fetchNextPage();
	}, [skipPage, isFetching, fetchNextPage]);
	return (
		<section className="space-y-6">
			<PageHead title={t.title}>
				<Button
					variant="outline"
					size="sm"
					disabled={list.isFetching}
					onClick={() => list.refetch()}
				>
					{t.refresh}
				</Button>
			</PageHead>
			<div className="space-y-2">
				<label htmlFor="messaging-search" className={kicker}>
					{t.search}
				</label>
				<div className="relative">
					<Icon
						name="search"
						className="absolute top-1/2 left-3 size-4 text-muted-foreground pointer-events-none -translate-y-1/2"
					/>
					<input
						id="messaging-search"
						type="search"
						autoComplete="off"
						className={`${field} h-11 pr-3 pl-9 [&::-webkit-search-cancel-button]:appearance-none`}
						placeholder={t.searchPlaceholder}
						maxLength={80}
						value={q}
						onChange={(e) => setQ(e.target.value)}
					/>
				</div>
				<details className="text-xs text-muted-foreground group">
					<summary className="inline-flex items-center gap-1.5 list-none cursor-pointer [&::-webkit-details-marker]:hidden hover:text-foreground">
						<Icon name="info" className="size-3.5" />
						{t.policyToggle}
					</summary>
					<p className="border-l border-hair mt-1.5 pl-3 leading-relaxed">
						{t.policy}
					</p>
				</details>
			</div>
			{search.isError && <Failure>{errorText(search.error, locale)}</Failure>}
			{searching && (
				<div>
					<h2 className={`${kicker} pb-2`}>{t.results}</h2>
					{search.isFetching && !search.data ? (
						<Status>{common[locale].loading}</Status>
					) : search.data?.peers.length ? (
						<ul className="divide-y divide-hair border-y border-hair">
							{search.data.peers.map((p) => (
								<li
									key={p.id}
									className="relative flex items-center gap-3 py-3"
								>
									<Jersey number={null} name={p.name} image={p.image} />
									<Link
										to="/$locale/messages/$id"
										params={{ locale, id: p.id }}
										className="flex-1 min-w-0 truncate text-sm font-semibold after:absolute after:inset-0"
									>
										{p.name ?? p.id}
									</Link>
									<Icon name="arrow" className="size-4 text-muted-foreground" />
								</li>
							))}
						</ul>
					) : (
						search.data && (
							<p className="py-3 text-sm text-muted-foreground">{t.noPeers}</p>
						)
					)}
				</div>
			)}
			<div>
				<h2 className={`${kicker} pb-2`}>{t.conversations}</h2>
				{(list.isPending || skipPage) && (
					<Status>{common[locale].loading}</Status>
				)}
				{list.isError && (
					<Failure onRetry={() => list.refetch()} label={common[locale].retry}>
						{errorText(list.error, locale)}
					</Failure>
				)}
				{conversations.length > 0 && (
					<ul className="divide-y divide-hair border-y border-hair">
						{conversations.map((c) => (
							<ConversationRow
								key={c.id}
								conversation={c}
								ownerId={ownerId}
								locale={locale}
								now={now}
							/>
						))}
					</ul>
				)}
				{list.data && !conversations.length && !hasNextPage && (
					<div className="flex flex-col items-center gap-3 border-y border-hair py-14 text-center">
						<Icon name="comment" className="size-9 text-muted-foreground" />
						<p className="text-sm font-medium">{t.empty}</p>
						<p className="max-w-xs text-xs text-muted-foreground">
							{t.emptyHint}
						</p>
						<Link
							to="/$locale/explore"
							params={{ locale }}
							search={{ q: "", tab: "users" }}
							className={buttonVariants({ variant: "link", size: "inline" })}
						>
							{t.explore}
						</Link>
					</div>
				)}
				{list.hasNextPage && (
					<div className="pt-4 text-center">
						<Button
							variant="outline"
							size="sm"
							disabled={list.isFetchingNextPage}
							onClick={() => list.fetchNextPage()}
						>
							{t.more}
						</Button>
					</div>
				)}
			</div>
		</section>
	);
}
