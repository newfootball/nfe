import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { Icon, type IconName } from "../components/home/icon";
import { Jersey } from "../components/home/jersey";
import { Button } from "../components/ui/button";
import { getSession } from "../lib/auth";
import { type Locale, messages } from "../lib/messages";
import {
	notificationOptions,
	notificationPreferencesOptions,
	removeNotifications,
	setNotificationPreferences,
	setNotificationsRead,
	unreadNotificationOptions,
} from "../lib/notification";
import {
	isModerationType,
	MUTABLE_NOTIFICATION_TYPES,
	type MutableNotificationType,
	type Notification,
} from "../lib/notification-contract";
import type {
	NotificationDeleteInput,
	NotificationMarkInput,
} from "../lib/notification-input";
import {
	formatNotificationDate,
	notificationMessages,
	notificationText,
} from "../lib/notification-messages";

export const Route = createFileRoute("/$locale/notifications")({
	beforeLoad: async ({ params }) => {
		const r = await getSession();
		if (!r.ok || !r.value)
			throw redirect({
				to: "/$locale/sign-in",
				params: { locale: params.locale },
				search: { returnTo: `/${params.locale}/notifications` },
			});
		return { notificationViewerId: r.value.id };
	},
	loader: ({ context }) =>
		context.queryClient.ensureInfiniteQueryData(
			notificationOptions(context.notificationViewerId),
		),
	staleTime: 0,
	gcTime: 0,
	component: Page,
});

const kicker =
	"font-label text-[11px] uppercase tracking-[0.16em] text-muted-foreground";
const typeIcon: Record<Notification["type"], IconName> = {
	LIKE: "heart",
	COMMENT: "comment",
	FOLLOW: "user",
	MESSAGE: "comment",
	POST_REJECTED: "shield",
	POST_RESTORED: "check",
	REPORT_REVIEWED: "flag",
};

type Target =
	| { to: "/$locale/messages/$id"; params: { locale: Locale; id: string } }
	| { to: "/$locale/user/$id"; params: { locale: Locale; id: string } }
	| { to: "/$locale/post/$id"; params: { locale: Locale; id: string } }
	| { to: "/$locale/post/my"; params: { locale: Locale } };
function target(item: Notification, locale: Locale): Target | null {
	const id = item.target.id;
	if (!item.target.available || !id) return null;
	if (item.type === "MESSAGE")
		return { to: "/$locale/messages/$id", params: { locale, id } };
	if (item.type === "FOLLOW")
		return { to: "/$locale/user/$id", params: { locale, id } };
	if (item.type === "POST_REJECTED")
		return { to: "/$locale/post/my", params: { locale } };
	return { to: "/$locale/post/$id", params: { locale, id } };
}

function Page() {
	const { locale, notificationViewerId: viewerId } = Route.useRouteContext(),
		client = useQueryClient(),
		options = notificationOptions(viewerId),
		query = useInfiniteQuery(options),
		t = notificationMessages[locale];
	const owner = () =>
		client.getQueryCache().find({ queryKey: options.queryKey });
	// Capture cache ownership, so a late A->B->A mutation cannot invalidate a new cache.
	async function settle(
		run: () => Promise<{ ok: boolean; more: boolean; error?: string }>,
	) {
		const initial = owner();
		for (;;) {
			if (owner() !== initial) return;
			const r = await run();
			if (!r.ok) throw new Error(r.error);
			if (!r.more) break;
		}
		await client.invalidateQueries({
			queryKey: unreadNotificationOptions(viewerId).queryKey,
		});
		if (owner() === initial)
			await client.invalidateQueries({ queryKey: options.queryKey });
	}
	const mark = useMutation({
		mutationFn: (input: NotificationMarkInput) =>
			settle(async () => {
				const r = await setNotificationsRead({ data: input });
				return r.ok
					? { ok: true, more: r.value.more }
					: { ok: false, more: false, error: r.error };
			}),
	});
	const remove = useMutation({
		mutationFn: (input: NotificationDeleteInput) =>
			settle(async () => {
				const r = await removeNotifications({ data: input });
				return r.ok
					? { ok: true, more: r.value.more }
					: { ok: false, more: false, error: r.error };
			}),
	});
	const items = query.data?.pages.flatMap((p) => p.notifications) ?? [],
		unread = query.data?.pages[0]?.unread ?? 0,
		fresh = items.filter((i) => !i.readAt),
		earlier = items.filter((i) => i.readAt),
		busy = mark.isPending || remove.isPending;
	const row = (item: Notification) => (
		<Row
			key={item.id}
			item={item}
			locale={locale}
			busy={busy}
			onMark={() => {
				if (!item.readAt) mark.mutate({ viewerId, mode: "one", id: item.id });
			}}
			onRemove={() => remove.mutate({ viewerId, mode: "one", id: item.id })}
		/>
	);
	return (
		<section className="space-y-6 max-w-2xl mx-auto">
			<header className="flex flex-wrap items-center justify-between gap-3 border-b border-hair pb-4">
				<div className="flex items-center gap-3">
					<h1 className="font-oswald text-2xl font-bold uppercase tracking-wide">
						{t.title}
					</h1>
					<span
						aria-live="polite"
						data-testid="notification-badge"
						className="rounded-full px-2 py-0.5 font-label text-xs bg-primary text-primary-foreground tabular-nums"
						hidden={unread === 0}
					>
						<span className="sr-only">{t.unread}: </span>
						{unread}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					{unread > 0 && (
						<Button
							variant="outline"
							size="sm"
							disabled={busy}
							onClick={() => mark.mutate({ viewerId, mode: "all" })}
						>
							<Icon name="check" />
							{t.all}
						</Button>
					)}
					{earlier.length > 0 && (
						<Button
							variant="outline"
							size="sm"
							disabled={busy}
							onClick={() => remove.mutate({ viewerId, mode: "read" })}
						>
							{t.clearRead}
						</Button>
					)}
				</div>
			</header>
			{query.isPending && <Status>{messages[locale].loading}</Status>}
			{(query.isError || mark.isError || remove.isError) && (
				<p
					role="alert"
					className="flex items-center justify-between gap-3 border-l-2 border-primary py-2 pl-3 text-sm"
				>
					<span>{t.error}</span>
					<Button variant="outline" size="sm" onClick={() => query.refetch()}>
						{messages[locale].retry}
					</Button>
				</p>
			)}
			{query.data && items.length === 0 && (
				<div className="flex flex-col items-center gap-3 border-y border-hair py-14 text-center">
					<Icon name="bell" className="size-9 text-muted-foreground" />
					<p className="text-sm font-medium">{t.empty}</p>
					<p className="max-w-xs text-xs text-muted-foreground">
						{t.emptyHint}
					</p>
				</div>
			)}
			{fresh.length > 0 && <Group title={t.unread}>{fresh.map(row)}</Group>}
			{earlier.length > 0 && (
				<Group title={t.earlier}>{earlier.map(row)}</Group>
			)}
			{query.hasNextPage && (
				<div className="text-center">
					<Button
						variant="outline"
						size="sm"
						disabled={query.isFetchingNextPage}
						onClick={() => query.fetchNextPage()}
					>
						{t.more}
					</Button>
				</div>
			)}
			<Preferences viewerId={viewerId} locale={locale} />
		</section>
	);
}

function Status({ children }: { children: ReactNode }) {
	return (
		<p role="status" className="py-6 text-center text-sm text-muted-foreground">
			{children}
		</p>
	);
}
function Group({ title, children }: { title: string; children: ReactNode }) {
	return (
		<div>
			<h2 className={`${kicker} pb-2`}>{title}</h2>
			<ul className="divide-y divide-hair border-y border-hair">{children}</ul>
		</div>
	);
}
function Row({
	item,
	locale,
	busy,
	onMark,
	onRemove,
}: {
	item: Notification;
	locale: Locale;
	busy: boolean;
	onMark: () => void;
	onRemove: () => void;
}) {
	const t = notificationMessages[locale],
		unread = !item.readAt,
		to = target(item, locale),
		body = (
			<>
				<span
					className={`block text-sm ${unread ? "font-semibold" : "text-foreground/80"}`}
				>
					{notificationText(locale, item)}
				</span>
				<span className="block text-xs text-muted-foreground">
					<time dateTime={item.createdAt}>
						{formatNotificationDate(locale, item.createdAt)}
					</time>
					{!to && <> · {t.unavailable}</>}
				</span>
			</>
		),
		cover = "min-w-0 flex-1 text-left after:absolute after:inset-0";
	return (
		<li
			className="relative flex items-center gap-3 py-3.5 pl-3"
			data-testid="notification-item"
			data-type={item.type}
			data-read={unread ? "false" : "true"}
		>
			{unread && (
				<span className="absolute top-3 bottom-3 left-0 w-0.5 rounded-full bg-primary" />
			)}
			<span className="relative">
				{isModerationType(item.type) ? (
					<span className="flex items-center justify-center size-10 rounded-full border border-hair">
						<Icon name={typeIcon[item.type]} className="size-5" />
					</span>
				) : (
					<>
						<Jersey
							number={null}
							name={item.actor.name}
							image={item.actor.image}
							size={40}
						/>
						<span className="absolute flex items-center justify-center size-5 rounded-full border border-hair bg-background -right-1 -bottom-1">
							<Icon name={typeIcon[item.type]} className="size-3" />
						</span>
					</>
				)}
			</span>
			{to ? (
				<Link {...to} onClick={onMark} className={cover}>
					{body}
				</Link>
			) : (
				<div className={cover}>{body}</div>
			)}
			{unread && (
				<Button
					variant="ghost"
					size="icon"
					className="relative z-10 text-muted-foreground"
					aria-label={t.mark}
					title={t.mark}
					disabled={busy}
					onClick={onMark}
				>
					<Icon name="check" />
				</Button>
			)}
			<Button
				variant="ghost"
				size="icon"
				className="relative z-10 text-muted-foreground"
				aria-label={t.remove}
				title={t.remove}
				disabled={busy}
				onClick={onRemove}
			>
				<Icon name="close" />
			</Button>
		</li>
	);
}

function Preferences({
	viewerId,
	locale,
}: {
	viewerId: string;
	locale: Locale;
}) {
	const t = notificationMessages[locale],
		client = useQueryClient(),
		options = notificationPreferencesOptions(viewerId),
		prefs = useQuery(options),
		[saved, setSaved] = useState(false);
	const save = useMutation({
		mutationFn: async (muted: MutableNotificationType[]) => {
			const r = await setNotificationPreferences({ data: { viewerId, muted } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		onMutate: () => setSaved(false),
		onSuccess: (value) => {
			client.setQueryData(options.queryKey, value);
			setSaved(true);
		},
	});
	const muted = prefs.data?.muted ?? [];
	return (
		<details className="border-t border-hair pt-4 group">
			<summary className="flex items-center justify-between list-none cursor-pointer [&::-webkit-details-marker]:hidden">
				<span className={kicker}>{t.preferences}</span>
				<Icon
					name="arrow"
					className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
				/>
			</summary>
			<div className="space-y-3 pt-3">
				{prefs.isPending && <Status>{messages[locale].loading}</Status>}
				{prefs.isError && <p role="alert">{t.error}</p>}
				{prefs.data && !prefs.data.available && (
					<p className="text-sm text-muted-foreground">
						{t.preferencesUnavailable}
					</p>
				)}
				{prefs.data?.available && (
					<fieldset disabled={save.isPending} className="space-y-1">
						<legend className="pb-2 text-sm text-muted-foreground">
							{t.preferencesHint}
						</legend>
						{MUTABLE_NOTIFICATION_TYPES.map((type) => (
							<label
								key={type}
								className="flex items-center justify-between gap-4 py-2 text-sm cursor-pointer"
							>
								{t.types[type]}
								<input
									type="checkbox"
									className="size-4 accent-primary"
									data-testid={`notification-pref-${type}`}
									checked={!muted.includes(type)}
									onChange={(e) =>
										save.mutate(
											e.target.checked
												? muted.filter((m) => m !== type)
												: [...muted, type],
										)
									}
								/>
							</label>
						))}
					</fieldset>
				)}
				{save.isError && <p role="alert">{t.error}</p>}
				{saved && (
					<p role="status" className="text-xs text-muted-foreground">
						{t.preferencesSaved}
					</p>
				)}
			</div>
		</details>
	);
}
