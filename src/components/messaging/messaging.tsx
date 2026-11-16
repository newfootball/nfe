import {
	type InfiniteData,
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ago } from "../../lib/home-contract";
import { messages as common, type Locale } from "../../lib/messages";
import {
	conversationsOptions,
	markRead,
	messageHistoryOptions,
	messagePeersOptions,
	messagingKey,
	sendMessage,
} from "../../lib/messaging";
import type {
	Conversation,
	ConversationPage,
	MessagePage,
	MessagingError,
	PrivateMessage,
} from "../../lib/messaging-contract";
import { messagingMessages } from "../../lib/messaging-messages";
import { getPublicProfile } from "../../lib/profile";
import { Icon } from "../home/icon";
import { Jersey } from "../home/jersey";
import { Button, buttonVariants } from "../ui/button";

function errorText(error: unknown, locale: Locale) {
	const key = error instanceof Error ? error.message : String(error);
	return (
		messagingMessages[locale].errors[key as MessagingError] ??
		messagingMessages[locale].errors.unavailable
	);
}
const field =
	"w-full rounded-[10px] border border-hair bg-background text-sm placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none";
const kicker =
	"font-label text-[11px] uppercase tracking-[0.16em] text-muted-foreground";

function PageHead({
	title,
	children,
}: {
	title: string;
	children?: ReactNode;
}) {
	return (
		<header className="flex items-center justify-between gap-3 border-b border-hair pb-4">
			<h1 className="font-oswald text-2xl font-bold uppercase tracking-wide">
				{title}
			</h1>
			<div className="flex items-center gap-2">{children}</div>
		</header>
	);
}
function Status({ children }: { children: ReactNode }) {
	return (
		<p role="status" className="py-6 text-center text-sm text-muted-foreground">
			{children}
		</p>
	);
}
function Failure({
	children,
	onRetry,
	label,
}: {
	children: ReactNode;
	onRetry?: () => void;
	label?: string;
}) {
	return (
		<p
			role="alert"
			className="flex items-center justify-between gap-3 border-l-2 border-primary py-2 pl-3 text-sm"
		>
			<span>{children}</span>
			{onRetry && (
				<Button variant="outline" size="sm" onClick={onRetry}>
					{label}
				</Button>
			)}
		</p>
	);
}

async function peerProfile(id: string) {
	try {
		const r = await getPublicProfile({ data: { id } });
		return r.ok && r.value
			? { name: r.value.name, image: r.value.image }
			: null;
	} catch {
		return null;
	}
}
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
		mine = c.latest.fromUserId === ownerId;
	return (
		<li className="relative flex items-center gap-3 py-3.5 pl-3">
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
						{c.latest.content}
					</p>
					{unread && (
						<span className="shrink-0 rounded-full px-2 py-0.5 font-semibold bg-primary text-[11px] text-primary-foreground tabular-nums">
							<span aria-hidden="true">{c.unread}</span>
							<span className="sr-only">{t.unreadCount(c.unread)}</span>
						</span>
					)}
				</div>
			</div>
		</li>
	);
}
function MessageBubble({
	message: m,
	mine,
	grouped,
	locale,
}: {
	message: PrivateMessage;
	mine: boolean;
	grouped: boolean;
	locale: Locale;
}) {
	const t = messagingMessages[locale],
		pending = m.id.startsWith("pending-"),
		state = pending ? t.pending : m.readAt ? t.read : t.unread;
	return (
		<li
			data-message-id={m.id}
			className={`flex flex-col gap-1 max-w-[82%] ${mine ? "items-end self-end" : "items-start self-start"} ${grouped ? "" : "mb-2"}`}
		>
			<p
				className={`rounded-2xl px-3.5 py-2 whitespace-pre-wrap text-sm leading-relaxed break-words ${mine ? "rounded-br-sm bg-foreground text-background" : "rounded-bl-sm border border-hair bg-background"} ${pending ? "opacity-60" : ""}`}
			>
				{m.content}
			</p>
			<span className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground tabular-nums">
				<time dateTime={m.createdAt}>
					{new Date(m.createdAt).toLocaleString(locale, {
						timeZone: "UTC",
						day: "numeric",
						month: "short",
						hour: "2-digit",
						minute: "2-digit",
					})}
				</time>
				<span aria-hidden="true">·</span>
				<span
					className={!pending && !m.readAt && !mine ? "text-amber-600" : ""}
				>
					{state}
				</span>
			</span>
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
				{list.isPending && <Status>{common[locale].loading}</Status>}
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
				{list.data && !conversations.length && (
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
export function MessageThread({
	ownerId,
	peerId,
	locale,
}: {
	ownerId: string;
	peerId: string;
	locale: Locale;
}) {
	const t = messagingMessages[locale],
		client = useQueryClient(),
		options = messageHistoryOptions(ownerId, peerId);
	const [content, setContent] = useState(""),
		[notice, setNotice] = useState(""),
		[sending, setSending] = useState(false),
		[reading, setReading] = useState(false);
	const history = useInfiniteQuery({
		...options,
		refetchInterval: sending ? false : options.refetchInterval,
	});
	const retry = useRef<{ content: string; requestId: string } | null>(null),
		live = useRef(true);
	useEffect(() => {
		live.current = true;
		return () => {
			live.current = false;
		};
	}, []);
	const messages = history.data?.pages.flatMap((p) => p.messages) ?? [];
	const unread = messages
		.filter((m) => m.toUserId === ownerId && !m.readAt)
		.map((m) => m.id)
		.slice(0, 30);
	async function send() {
		if (sending || !content.trim()) return;
		setSending(true);
		setNotice("");
		const text = content.trim();
		if (retry.current?.content !== text)
			retry.current = { content: text, requestId: crypto.randomUUID() };
		const request = retry.current;
		await client.cancelQueries({ queryKey: options.queryKey });
		const before = client.getQueryData<InfiniteData<MessagePage>>(
			options.queryKey,
		);
		const at = new Date().toISOString(),
			optimisticId = `pending-${request.requestId}`;
		if (before)
			client.setQueryData<InfiniteData<MessagePage>>(options.queryKey, {
				...before,
				pages: before.pages.map((page, i) =>
					i === 0
						? {
								...page,
								messages: [
									{
										id: optimisticId,
										fromUserId: ownerId,
										toUserId: peerId,
										content: text,
										createdAt: at,
										updatedAt: at,
										readAt: null,
									},
									...page.messages,
								],
							}
						: page,
				),
			});
		try {
			const r = await sendMessage({ data: { toUserId: peerId, ...request } });
			if (!live.current || !client.getQueryState(options.queryKey)) return;
			if (!r.ok) throw new Error(r.error);
			if (r.value.ownerId !== ownerId) throw new Error("unauthorized");
			setContent("");
			retry.current = null;
			await client.invalidateQueries({ queryKey: messagingKey(ownerId) });
		} catch (e) {
			if (live.current && client.getQueryState(options.queryKey)) {
				if (before) client.setQueryData(options.queryKey, before);
				setNotice(errorText(e, locale));
			}
		} finally {
			if (live.current) setSending(false);
		}
	}
	const cached = client
			.getQueryData<InfiniteData<ConversationPage>>(
				conversationsOptions(ownerId).queryKey,
			)
			?.pages.flatMap((p) => p.conversations)
			.find((c) => c.peer.id === peerId)?.peer,
		profile = useQuery({
			queryKey: ["messaging-peer", peerId],
			queryFn: () => peerProfile(peerId),
			enabled: !cached,
			staleTime: 300_000,
			retry: false,
		}),
		peer = cached ?? profile.data;
	async function readAll() {
		setReading(true);
		setNotice("");
		try {
			const r = await markRead({ data: { ids: unread } });
			if (!r.ok) throw new Error(r.error);
			if (live.current && client.getQueryState(options.queryKey))
				await client.invalidateQueries({
					queryKey: messagingKey(ownerId),
				});
		} catch (e) {
			if (live.current) setNotice(errorText(e, locale));
		} finally {
			if (live.current) setReading(false);
		}
	}
	const ordered = [...messages].reverse();
	return (
		<section className="flex flex-col gap-4">
			<Link
				to="/$locale/messages"
				params={{ locale }}
				className="inline-flex items-center gap-1.5 w-fit text-xs text-muted-foreground hover:text-foreground"
			>
				<Icon name="arrow" className="size-3.5 rotate-180" />
				{t.back}
			</Link>
			<PageHead title={t.title}>
				{unread.length > 0 && (
					<Button
						variant="outline"
						size="sm"
						disabled={reading}
						onClick={readAll}
					>
						{t.markRead}
					</Button>
				)}
				<Button
					variant="outline"
					size="sm"
					disabled={history.isFetching}
					onClick={() => history.refetch()}
				>
					{t.refresh}
				</Button>
			</PageHead>
			<div className="flex items-center gap-3">
				<Jersey
					number={null}
					name={peer?.name ?? null}
					image={peer?.image}
					size={40}
				/>
				<p className="truncate text-sm font-semibold">{peer?.name ?? peerId}</p>
			</div>
			{history.isPending && <Status>{common[locale].loading}</Status>}
			{history.isError && (
				<Failure onRetry={() => history.refetch()} label={common[locale].retry}>
					{errorText(history.error, locale)}
				</Failure>
			)}
			<div className="border-y border-hair py-4">
				{history.hasNextPage && (
					<div className="pb-4 text-center">
						<Button
							variant="ghost"
							size="sm"
							disabled={history.isFetchingNextPage}
							onClick={() => history.fetchNextPage()}
						>
							{t.more}
						</Button>
					</div>
				)}
				<ol className="flex flex-col gap-2">
					{ordered.map((m, i) => (
						<MessageBubble
							key={m.id}
							message={m}
							mine={m.fromUserId === ownerId}
							grouped={ordered[i + 1]?.fromUserId === m.fromUserId}
							locale={locale}
						/>
					))}
				</ol>
				{history.data && !messages.length && (
					<div className="flex flex-col items-center gap-3 py-12 text-muted-foreground">
						<Icon name="comment" className="size-9" />
						<p className="text-sm">{t.emptyHistory}</p>
					</div>
				)}
			</div>
			{notice && <Failure>{notice}</Failure>}
			<form
				onSubmit={(e) => {
					e.preventDefault();
					void send();
				}}
				className="sticky bottom-0 flex items-end gap-2 pt-1 pb-4 bg-background"
			>
				<label htmlFor="messaging-content" className="sr-only">
					{t.content}
				</label>
				<textarea
					id="messaging-content"
					className={`${field} flex-1 max-h-40 min-h-11 px-3 py-2.5 resize-y`}
					rows={1}
					placeholder={t.content}
					required
					minLength={1}
					maxLength={2000}
					value={content}
					disabled={sending}
					onChange={(e) => setContent(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
							e.preventDefault();
							void send();
						}
					}}
				/>
				<Button
					type="submit"
					className="h-11"
					disabled={sending || !content.trim()}
				>
					{sending ? t.pending : t.send}
				</Button>
			</form>
		</section>
	);
}
