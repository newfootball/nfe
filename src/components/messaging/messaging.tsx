import {
	type InfiniteData,
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { useHydrated } from "../../lib/hydrated";
import { messages as common, type Locale } from "../../lib/messages";
import {
	conversationsOptions,
	deleteMessage,
	markRead,
	messageHistoryOptions,
	messagingKey,
	sendMessage,
} from "../../lib/messaging";
import type {
	ConversationPage,
	MessagePage,
	PrivateMessage,
} from "../../lib/messaging-contract";
import { messagingMessages } from "../../lib/messaging-messages";
import { getPublicProfile } from "../../lib/profile";
import { peerSummary } from "../../lib/profile-role";
import { Icon } from "../home/icon";
import { Jersey } from "../home/jersey";
import { ReportForm } from "../moderation/report-form";
import { Button } from "../ui/button";
import { DeleteConfirm } from "./delete-confirm";
import {
	ImageUnavailable,
	MessagePicture,
	useImageAttachment,
} from "./message-image";
import { errorText, Failure, field, PageHead, Status } from "./messaging-ui";

async function peerProfile(id: string) {
	try {
		const r = await getPublicProfile({ data: { id } });
		return r.ok ? r.value : null;
	} catch {
		return null;
	}
}
function MessageBubble({
	message: m,
	mine,
	grouped,
	continued,
	locale,
}: {
	message: PrivateMessage;
	mine: boolean;
	grouped: boolean;
	continued: boolean;
	locale: Locale;
}) {
	const [confirming, setConfirming] = useState(false);
	const t = messagingMessages[locale],
		hydrated = useHydrated(),
		pending = m.id.startsWith("pending-"),
		state = pending ? t.pending : m.readAt ? t.read : t.unread;
	return (
		<li
			data-message-id={m.id}
			className={`flex flex-col gap-1 max-w-[82%] ${mine ? "items-end self-end" : "items-start self-start"} ${continued ? "mt-1" : "mt-4"}`}
		>
			{m.image && (
				<MessagePicture
					image={m.image}
					alt={mine ? t.imageSent : t.imageReceived}
					locale={locale}
					className={pending ? "opacity-60" : undefined}
				/>
			)}
			{m.content && (
				<p
					className={`rounded-2xl px-3.5 py-2 whitespace-pre-wrap text-sm leading-relaxed break-words ${mine ? "rounded-br-sm bg-foreground text-background" : "rounded-bl-sm border border-hair bg-background"} ${pending ? "opacity-60" : ""}`}
				>
					{m.content}
				</p>
			)}
			{!m.image && !m.content && <ImageUnavailable locale={locale} />}
			{!grouped && (
				<span className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground tabular-nums">
					<time dateTime={m.createdAt}>
						{new Date(m.createdAt).toLocaleString(locale, {
							day: "numeric",
							month: "short",
							...(hydrated
								? { hour: "2-digit", minute: "2-digit" }
								: { timeZone: "UTC" }),
						})}
					</time>
					<span aria-hidden="true">·</span>
					<span
						className={!pending && !m.readAt && !mine ? "text-amber-600" : ""}
					>
						{state}
					</span>
				</span>
			)}
			{mine && !pending && !confirming && (
				<button
					type="button"
					aria-label={t.removeMessage}
					onClick={() => setConfirming(true)}
					className="inline-flex items-center gap-1 px-1 text-[12.5px] text-muted-foreground transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary hover:text-foreground"
				>
					<Icon name="trash" className="size-3.5" />
					{t.remove}
				</button>
			)}
			{mine && confirming && (
				<DeleteConfirm
					className="items-end px-1 text-right"
					ownerId={m.fromUserId}
					locale={locale}
					prompt={t.removeMessageConfirm}
					run={() => deleteMessage({ data: { id: m.id } })}
					onClose={() => setConfirming(false)}
				/>
			)}
			{!mine && !pending && (
				<ReportForm
					target={{ type: "MESSAGE", id: m.id }}
					locale={locale}
					compact
				/>
			)}
		</li>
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
		[sending, setSending] = useState(false);
	const history = useInfiniteQuery({
		...options,
		refetchInterval: sending ? false : options.refetchInterval,
	});
	const attachment = useImageAttachment(locale),
		fileInput = useRef<HTMLInputElement>(null);
	const retry = useRef<{
			content: string;
			requestId: string;
			imageId: string | null;
		} | null>(null),
		live = useRef(true),
		reading = useRef(false),
		attempted = useRef(new Set<string>());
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
	const image = attachment.image,
		canAttach = history.data?.pages[0]?.images ?? false,
		sendable =
			!sending &&
			!attachment.busy &&
			attachment.attached === Boolean(image) &&
			Boolean(content.trim() || image);
	async function send() {
		if (!sendable) return;
		setSending(true);
		setNotice("");
		const text = content.trim();
		const imageId = image?.id ?? null;
		if (retry.current?.content !== text || retry.current.imageId !== imageId)
			retry.current = {
				content: text,
				requestId: crypto.randomUUID(),
				imageId,
			};
		const request = retry.current;
		await client.cancelQueries({ queryKey: options.queryKey });
		const before = client.getQueryData<
			InfiniteData<MessagePage, string | null>
		>(options.queryKey);
		const at = new Date().toISOString(),
			optimisticId = `pending-${request.requestId}`;
		if (before)
			client.setQueryData<InfiniteData<MessagePage, string | null>>(
				options.queryKey,
				{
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
											image,
										},
										...page.messages,
									],
								}
							: page,
					),
				},
			);
		try {
			const r = await sendMessage({ data: { toUserId: peerId, ...request } });
			if (!live.current || !client.getQueryState(options.queryKey)) return;
			if (!r.ok) throw new Error(r.error);
			if (r.value.ownerId !== ownerId) throw new Error("unauthorized");
			setContent("");
			attachment.sent();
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
			staleTime: 300_000,
			retry: false,
		}),
		peer = cached ?? profile.data,
		about = profile.data && peerSummary(profile.data, locale),
		peerLabel = useId();
	const [readTick, setReadTick] = useState(0);
	const pendingRead = unread
		.filter((id) => !attempted.current.has(id))
		.join(",");
	useEffect(() => {
		if (!pendingRead) return;
		const read = async () => {
			if (reading.current || document.visibilityState !== "visible") return;
			const ids = pendingRead.split(",");
			reading.current = true;
			for (const id of ids) attempted.current.add(id);
			const r = await markRead({ data: { ids } }).catch(() => null);
			if (r?.ok && live.current)
				await client
					// Marking as read must not abort older messages being loaded.
					.invalidateQueries(
						{ queryKey: messagingKey(ownerId) },
						{ cancelRefetch: false },
					)
					.catch(() => {});
			reading.current = false;
			if (live.current) setReadTick((n) => n + 1);
		};
		void read();
		document.addEventListener("visibilitychange", read);
		return () => document.removeEventListener("visibilitychange", read);
	}, [pendingRead, readTick, client, ownerId]);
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
				<Button
					variant="outline"
					size="sm"
					disabled={history.isFetching}
					onClick={() => history.refetch()}
				>
					{t.refresh}
				</Button>
			</PageHead>
			{peer ? (
				<Link
					to="/$locale/user/$id"
					params={{ locale, id: peerId }}
					aria-labelledby={`${peerLabel}-name`}
					aria-describedby={about ? `${peerLabel}-about` : undefined}
					className="flex items-center gap-3 w-fit max-w-full rounded-md hover:opacity-80"
				>
					<Jersey
						number={null}
						name={peer.name ?? null}
						image={peer.image}
						size={40}
					/>
					<div className="min-w-0">
						<p
							id={`${peerLabel}-name`}
							className="truncate text-sm font-semibold"
						>
							{peer.name ?? peerId}
						</p>
						{about && (
							<p
								id={`${peerLabel}-about`}
								className="truncate text-xs text-muted-foreground"
							>
								{about}
							</p>
						)}
					</div>
				</Link>
			) : (
				<div className="flex items-center gap-3">
					<Jersey number={null} name={null} size={40} />
					<p className="truncate text-sm font-semibold">{peerId}</p>
				</div>
			)}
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
				<ol className="flex flex-col">
					{ordered.map((m, i) => (
						<MessageBubble
							key={m.id}
							message={m}
							mine={m.fromUserId === ownerId}
							grouped={ordered[i + 1]?.fromUserId === m.fromUserId}
							continued={ordered[i - 1]?.fromUserId === m.fromUserId}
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
				className="sticky bottom-0 flex flex-wrap items-end gap-2 pt-1 pb-4 bg-background"
			>
				{(attachment.attached || attachment.busy || attachment.failure) && (
					<div className="flex items-center gap-3 w-full">
						{attachment.url && (
							<img
								src={attachment.url}
								alt={t.imagePreview}
								className={`object-cover size-16 rounded-lg border border-hair ${image ? "" : "opacity-60"}`}
							/>
						)}
						{attachment.busy && (
							<p role="status" className="text-xs text-muted-foreground">
								{t.imagePreparing}
							</p>
						)}
						{attachment.failure && (
							<p role="alert" className="text-xs text-destructive">
								{attachment.failure}
							</p>
						)}
						{attachment.attached && attachment.failure && (
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={attachment.retry}
							>
								{common[locale].retry}
							</Button>
						)}
						{attachment.attached && (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={sending}
								onClick={attachment.remove}
							>
								{t.removeImage}
							</Button>
						)}
					</div>
				)}
				{canAttach && (
					<>
						<input
							ref={fileInput}
							type="file"
							accept="image/*"
							hidden
							onChange={(e) => {
								const selected = e.currentTarget.files?.[0];
								e.currentTarget.value = "";
								if (selected) void attachment.pick(selected);
							}}
						/>
						<Button
							type="button"
							variant="outline"
							size="icon"
							className="size-11"
							aria-label={t.addImage}
							disabled={sending || attachment.busy || attachment.attached}
							onClick={() => fileInput.current?.click()}
						>
							<Icon name="image" />
						</Button>
					</>
				)}
				<label htmlFor="messaging-content" className="sr-only">
					{t.content}
				</label>
				<textarea
					id="messaging-content"
					className={`${field} flex-1 max-h-40 min-h-11 px-3 py-2.5 resize-y`}
					rows={1}
					placeholder={t.content}
					required={!image}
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
				<Button type="submit" className="h-11" disabled={!sendable}>
					{sending ? t.pending : t.send}
				</Button>
			</form>
		</section>
	);
}
