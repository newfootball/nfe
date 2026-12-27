import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Fragment, type ReactNode, useState } from "react";
import { useResumeIntent, useSignInFor } from "../../lib/auth-intent-hooks";
import { followOptions, setFollowing } from "../../lib/follow";
import { optimisticFollow } from "../../lib/follow-contract";
import { followMessages } from "../../lib/follow-messages";
import { type Locale, messages } from "../../lib/messages";
import { setBlocked } from "../../lib/safety";
import { safetyMessages } from "../../lib/safety-messages";
import { cn } from "../../lib/utils";
import { Icon } from "../home/icon";
import { ReportForm } from "../moderation/report-form";
import { Button } from "../ui/button";

export function FollowControls({
	id,
	locale,
	owner,
	shareable = true,
}: {
	id: string;
	locale: Locale;
	owner?: ReactNode;
	shareable?: boolean;
}) {
	const navigate = useNavigate();
	const client = useQueryClient(),
		t = followMessages[locale];
	const options = followOptions(id),
		query = useQuery(options);
	const message = async (following: boolean) => {
		if (!following) await change.mutateAsync(true);
		await navigate({
			to: "/$locale/messages/$id",
			params: { locale, id },
		});
	};
	const change = useMutation({
		mutationFn: async (following: boolean) => {
			const r = await setFollowing({ data: { id, following } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		onMutate: async (following) => {
			await client.cancelQueries({ queryKey: options.queryKey });
			const previous = client.getQueryData(options.queryKey);
			if (previous)
				client.setQueryData(
					options.queryKey,
					optimisticFollow(previous, following),
				);
			return previous;
		},
		onError: (_error, _variables, previous) => {
			if (
				previous &&
				client.getQueryData(options.queryKey)?.viewerId === previous.viewerId
			)
				client.setQueryData(options.queryKey, previous);
		},
		onSuccess: (result) => {
			// If identity changed while this mutation was in flight, do not restore
			// a cache that clearIdentityCache already removed.
			if (
				client.getQueryData(options.queryKey)?.viewerId ===
				result.state.viewerId
			)
				client.setQueryData(options.queryKey, result.state);
		},
		onSettled: async () => {
			await Promise.all([
				client.invalidateQueries({ queryKey: ["follows"] }),
				client.invalidateQueries({ queryKey: ["explore"] }),
			]);
		},
	});
	const data = query.data,
		canAct = Boolean(data?.viewerId && data.viewerId !== id && !data.blocked);
	useResumeIntent(locale, "follow", id, canAct, () => {
		if (!query.data?.following) change.mutate(true);
	});
	useResumeIntent(locale, "message", id, canAct, () => {
		void message(Boolean(query.data?.following)).catch(() => {});
	});
	if (query.isPending)
		return (
			<p role="status" className="text-sm text-muted-foreground">
				{messages[locale].loading}
			</p>
		);
	if (query.isError)
		return (
			<p role="alert">
				{t.error}{" "}
				<Button onClick={() => query.refetch()}>
					{messages[locale].retry}
				</Button>
			</p>
		);
	const state = query.data;
	return (
		<section className="space-y-5" aria-label={t.lists}>
			<p
				data-testid="follow-counts"
				className="flex divide-x divide-hair border-y border-hair"
			>
				{(["followers", "following"] as const).map((direction) => {
					const stat = (
						<Stat
							value={
								direction === "followers" ? state.followers : state.followings
							}
							label={t[direction]}
							className={direction === "following" ? "pl-4" : undefined}
						/>
					);
					return (
						<Fragment key={direction}>
							{state.viewerId === id ? (
								<Link
									to="/$locale/profile/follows"
									params={{ locale }}
									search={{ direction }}
									className="flex flex-1 transition-colors focus-visible:outline-2 focus-visible:outline-ring hover:text-primary"
								>
									{stat}
								</Link>
							) : (
								stat
							)}{" "}
						</Fragment>
					);
				})}
			</p>
			<div className="flex flex-wrap items-center gap-2">
				{!state.viewerId ? (
					<GuestFollow id={id} locale={locale} />
				) : state.viewerId === id ? (
					<OwnerActions locale={locale}>{owner}</OwnerActions>
				) : state.blocked ? (
					<BlockButton id={id} locale={locale} blocked />
				) : (
					<ViewerActions
						id={id}
						locale={locale}
						following={state.following}
						pending={change.isPending}
						onToggle={() => change.mutate(!state.following)}
						onMessage={() => message(state.following)}
					/>
				)}
				{shareable && <ShareButton locale={locale} />}
			</div>
			{state.viewerId && state.viewerId !== id && (
				<div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-[12.5px]">
					{state.blocked ? (
						<p role="status">{safetyMessages[locale].blockedNotice}</p>
					) : (
						<BlockButton id={id} locale={locale} blocked={false} />
					)}
					<ReportForm target={{ type: "USER", id }} locale={locale} compact />
				</div>
			)}
			{change.isError && <p role="alert">{t.error}</p>}
			{change.isSuccess && (
				<p role="status" className="sr-only">
					{t.updated}
				</p>
			)}
		</section>
	);
}
function Stat({
	value,
	label,
	className,
}: {
	value: number;
	label: string;
	className?: string;
}) {
	return (
		<span className={cn("flex flex-1 flex-col py-3", className)}>
			<span className="font-display leading-none text-[26px] tabular-nums">
				{value}
			</span>{" "}
			<span className="mt-1.5 font-label tracking-[0.16em] uppercase text-[11px] text-muted-foreground">
				{label}
			</span>
		</span>
	);
}
function ShareButton({ locale }: { locale: Locale }) {
	const t = followMessages[locale],
		[copied, setCopied] = useState(false);
	return (
		<Button
			variant="outline"
			size="icon"
			className="size-10"
			aria-label={copied ? t.copied : t.share}
			title={copied ? t.copied : t.share}
			onClick={() => {
				const url = window.location.href;
				if (navigator.share) void navigator.share({ url }).catch(() => {});
				else
					void navigator.clipboard
						?.writeText(url)
						.then(() => setCopied(true))
						.catch(() => {});
			}}
		>
			<Icon name={copied ? "check" : "share"} />
		</Button>
	);
}
function GuestFollow({ id, locale }: { id: string; locale: Locale }) {
	const t = followMessages[locale],
		signInFor = useSignInFor(locale),
		page = `/${locale}/user/${id}`;
	return (
		<>
			<Button
				size="lg"
				className="flex-1 sm:flex-none sm:min-w-36"
				aria-label={t.signIn}
				onClick={() => void signInFor("follow", id, page, false)}
			>
				<Icon name="plus" strokeWidth={1.75} />
				{t.follow}
			</Button>
			<Button
				variant="outline"
				size="lg"
				className="flex-1 sm:flex-none"
				aria-label={t.signInMessage}
				onClick={() => void signInFor("message", id, page, false)}
			>
				<Icon name="comment" />
				{t.message}
			</Button>
		</>
	);
}
function OwnerActions({
	locale,
	children,
}: {
	locale: Locale;
	children?: ReactNode;
}) {
	return (
		<>
			{children}
			<Button asChild variant="outline" size="lg">
				<Link
					to="/$locale/profile/follows"
					params={{ locale }}
					search={{ direction: "following" }}
				>
					{followMessages[locale].lists}
				</Link>
			</Button>
		</>
	);
}
function ViewerActions({
	locale,
	following,
	pending,
	onToggle,
	onMessage,
}: {
	id: string;
	locale: Locale;
	following: boolean;
	pending: boolean;
	onToggle: () => void;
	onMessage: () => Promise<void>;
}) {
	const t = followMessages[locale];
	return (
		<>
			<Button
				size="lg"
				variant={following ? "outline" : "default"}
				className="flex-1 sm:flex-none sm:min-w-36"
				disabled={pending}
				aria-pressed={following}
				aria-label={following ? t.unfollow : t.follow}
				onClick={onToggle}
			>
				<Icon name={following ? "check" : "plus"} strokeWidth={1.75} />
				{following ? t.followed : t.follow}
			</Button>
			<Button
				variant="outline"
				size="lg"
				className="flex-1 sm:flex-none"
				disabled={pending}
				title={following ? undefined : t.messageHint}
				onClick={() => void onMessage().catch(() => {})}
			>
				<Icon name="comment" />
				{t.message}
			</Button>
		</>
	);
}
function BlockButton({
	id,
	locale,
	blocked,
}: {
	id: string;
	locale: Locale;
	blocked: boolean;
}) {
	const client = useQueryClient(),
		t = safetyMessages[locale],
		[confirming, setConfirming] = useState(false);
	const change = useMutation({
		mutationFn: async (next: boolean) => {
			const r = await setBlocked({ data: { id, blocked: next } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		onSettled: async () => {
			setConfirming(false);
			await Promise.all(
				[
					"follows",
					"blocks",
					"feed",
					"explore",
					"interactions",
					"messages",
				].map((key) => client.invalidateQueries({ queryKey: [key] })),
			);
		},
	});
	if (blocked)
		return (
			<>
				<Button
					size="lg"
					variant="outline"
					disabled={change.isPending}
					onClick={() => change.mutate(false)}
				>
					{t.unblock}
				</Button>
				{change.isError && <p role="alert">{t.blockError}</p>}
			</>
		);
	return (
		<div
			className={
				confirming ? "flex flex-col items-start gap-2 basis-full" : "contents"
			}
		>
			{confirming ? (
				<>
					<p>{t.blockConfirm}</p>
					<span className="flex gap-2">
						<Button
							size="sm"
							variant="destructive"
							disabled={change.isPending}
							onClick={() => change.mutate(true)}
						>
							{t.block}
						</Button>
						<Button
							size="sm"
							variant="ghost"
							onClick={() => setConfirming(false)}
						>
							{t.cancel}
						</Button>
					</span>
				</>
			) : (
				<button
					type="button"
					className="inline-flex items-center gap-1 text-muted-foreground transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary hover:text-foreground"
					onClick={() => setConfirming(true)}
				>
					<Icon name="close" className="size-3.5" />
					{t.block}
				</button>
			)}
			{change.isError && <p role="alert">{t.blockError}</p>}
		</div>
	);
}
