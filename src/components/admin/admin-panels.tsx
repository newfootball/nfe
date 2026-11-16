import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import type { Locale } from "../../lib/messages";
import type {
	AdminDashboard,
	AdminPostDTO,
	AdminUserDTO,
	ReportDTO,
} from "../../lib/moderation-contract";
import type { AdminViewInput } from "../../lib/moderation-input";
import type { moderationMessages } from "../../lib/moderation-messages";
import { profileMessages } from "../../lib/profile-messages";
import { cn } from "../../lib/utils";
import { fieldClass } from "../settings";
import { Button } from "../ui/button";

type T = (typeof moderationMessages)[Locale];
const eyebrow =
	"font-label font-medium tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground";
const mono = "font-mono text-[12px] text-muted-foreground break-all";

export const day = (iso: string | null, locale: Locale) =>
	iso
		? new Date(iso).toLocaleDateString(locale, {
				day: "2-digit",
				month: "short",
				year: "numeric",
				timeZone: "UTC",
			})
		: "—";

export function AdminStats({
	summary,
	locale,
	t,
}: {
	summary: AdminDashboard;
	locale: Locale;
	t: T;
}) {
	const items = [
		[t.pending, summary.pending, summary.pending > 0],
		[t.users, summary.users, false],
		[t.onboarded, summary.onboarded, false],
		[t.posts, summary.posts, false],
		[t.published, summary.published, false],
		[t.rejected, summary.rejected, false],
	] as const;
	return (
		<dl className="grid grid-cols-2 border-y border-hair sm:grid-cols-3 lg:grid-cols-6">
			{items.map(([label, value, hot]) => (
				<div
					key={label}
					className="border-b border-hair py-4 pr-4 sm:[&:nth-last-child(-n+3)]:border-b-0 lg:border-b-0 [&:nth-last-child(-n+2)]:border-b-0"
				>
					<dt className={eyebrow}>{label}</dt>
					<dd
						className={cn(
							"mt-1 font-display text-[32px] leading-none tabular-nums",
							hot && "text-primary",
						)}
					>
						{value.toLocaleString(locale)}
					</dd>
				</div>
			))}
		</dl>
	);
}

export function AdminTabs({
	locale,
	current,
	t,
}: {
	locale: Locale;
	current: AdminViewInput["kind"];
	t: T;
}) {
	const tabs = [
		["reports", "PENDING"],
		["posts", "PUBLISHED"],
		["users", "PENDING"],
		["verifications", "PENDING"],
		["accounts", "PENDING"],
	] as const;
	return (
		<nav
			aria-label={t.admin}
			className="overflow-x-auto flex gap-6 border-b border-hair"
		>
			{tabs.map(([kind, status]) => (
				<Link
					key={kind}
					to="/$locale/admin"
					params={{ locale }}
					search={{ kind, q: "", status, cursor: null }}
					aria-current={current === kind ? "page" : undefined}
					className={cn(
						"-mb-px shrink-0 border-b-2 py-3 font-display uppercase tracking-[0.1em] text-[14px] transition-colors",
						current === kind
							? "border-primary text-foreground"
							: "border-transparent text-muted-foreground hover:text-foreground",
					)}
				>
					{t[kind]}
				</Link>
			))}
		</nav>
	);
}

export function StatusFilter<S extends string>({
	locale,
	search,
	statuses,
	label,
}: {
	locale: Locale;
	search: AdminViewInput;
	statuses: readonly S[];
	label: (s: S) => string;
}) {
	return (
		<nav className="flex flex-wrap gap-2">
			{statuses.map((status) => (
				<Link
					key={status}
					to="/$locale/admin"
					params={{ locale }}
					search={{ ...search, status, cursor: null }}
					aria-current={search.status === status ? "true" : undefined}
					className={cn(
						"rounded-full border px-3 py-1 text-[12.5px] transition-colors",
						search.status === status
							? "border-primary text-foreground"
							: "border-hair text-muted-foreground hover:text-foreground",
					)}
				>
					{label(status)}
				</Link>
			))}
		</nav>
	);
}

function Row({
	title,
	meta,
	children,
	aside,
}: {
	title: ReactNode;
	meta: ReactNode;
	children?: ReactNode;
	aside?: ReactNode;
}) {
	return (
		<article className="grid gap-3 border-b border-hair py-5 sm:grid-cols-[1fr_auto] sm:gap-6">
			<div className="space-y-2 min-w-0">
				<h2 className="font-semibold leading-snug text-[15.5px]">{title}</h2>
				<div className="space-y-1 text-[13px] text-muted-foreground">
					{meta}
				</div>
				{children}
			</div>
			{aside && (
				<div className="flex flex-wrap items-start gap-2 sm:justify-end">
					{aside}
				</div>
			)}
		</article>
	);
}

function Badge({ children, hot }: { children: ReactNode; hot?: boolean }) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 font-label font-medium tracking-[0.14em] uppercase text-[10.5px]",
				hot ? "text-primary" : "text-muted-foreground",
			)}
		>
			<span
				aria-hidden="true"
				className={cn(
					"size-1.5 rounded-full",
					hot ? "bg-primary" : "border border-muted-foreground",
				)}
			/>
			{children}
		</span>
	);
}

export function ReportRow({
	r,
	locale,
	t,
	busy,
	onDecide,
}: {
	r: ReportDTO;
	locale: Locale;
	t: T;
	busy: boolean;
	onDecide: (operation: "review" | "dismiss" | "reject") => void;
}) {
	return (
		<Row
			title={
				r.post && r.post.status === "PUBLISHED" ? (
					<Link
						to="/$locale/post/$id"
						params={{ locale, id: r.postId }}
						className="hover:text-primary"
					>
						{r.post.title}
					</Link>
				) : (
					(r.post?.title ?? t.missing)
				)
			}
			meta={
				<>
					<p className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge hot={r.status === "PENDING"}>{t.reasons[r.reason]}</Badge>
						<time dateTime={r.createdAt}>{day(r.createdAt, locale)}</time>
						<Link
							to="/$locale/user/$id"
							params={{ locale, id: r.userId }}
							className="underline-offset-2 hover:underline"
						>
							{t.reporter}
						</Link>
					</p>
					<p className={mono}>
						{r.postId} · {r.userId}
					</p>
				</>
			}
			aside={
				r.status === "PENDING" && r.post
					? (["review", "dismiss", "reject"] as const).map((operation) => (
							<Button
								key={operation}
								size="sm"
								variant={
									operation === "reject"
										? "destructive"
										: operation === "review"
											? "default"
											: "outline"
								}
								disabled={busy}
								onClick={() => onDecide(operation)}
							>
								{t[operation]}
							</Button>
						))
					: null
			}
		>
			{r.details && (
				<p className="border-l-2 border-hair pl-3 whitespace-pre-wrap text-[14px]">
					{r.details}
				</p>
			)}
		</Row>
	);
}

export function PostRow({
	p,
	locale,
	t,
	busy,
	onDecide,
}: {
	p: AdminPostDTO;
	locale: Locale;
	t: T;
	busy: boolean;
	onDecide: (operation: "reject" | "restore") => void;
}) {
	return (
		<Row
			title={
				p.status === "PUBLISHED" ? (
					<Link
						to="/$locale/post/$id"
						params={{ locale, id: p.id }}
						className="hover:text-primary"
					>
						{p.title}
					</Link>
				) : (
					p.title
				)
			}
			meta={
				<>
					<p className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge hot={p.status === "PUBLISHED"}>
							{t.postStatuses[p.status]}
						</Badge>
						{p.spamScore !== "NONE" && <Badge hot>{t.spam[p.spamScore]}</Badge>}
						<span>
							{t.created} {day(p.createdAt, locale)}
						</span>
						<Link
							to="/$locale/user/$id"
							params={{ locale, id: p.userId }}
							className="underline-offset-2 hover:underline"
						>
							{t.author}
						</Link>
					</p>
					<p className={mono}>
						{p.id} · {p.userId}
					</p>
				</>
			}
			aside={
				p.status === "PUBLISHED" ? (
					<Button
						size="sm"
						variant="destructive"
						disabled={busy}
						onClick={() => onDecide("reject")}
					>
						{t.reject}
					</Button>
				) : p.status === "REJECTED" ? (
					<Button
						size="sm"
						variant="outline"
						disabled={busy}
						onClick={() => onDecide("restore")}
					>
						{t.restore}
					</Button>
				) : null
			}
		/>
	);
}

export function UserRow({
	u,
	locale,
	t,
	busy,
	types,
	onRetype,
	onSuspend,
	onReinstate,
}: {
	u: AdminUserDTO;
	locale: Locale;
	t: T;
	busy: boolean;
	types: readonly string[];
	onRetype: (userType: string) => void;
	onSuspend: (reason: string, endsAt: string | null) => void;
	onReinstate: () => void;
}) {
	const p = profileMessages[locale];
	const label = (v: string) => p.types[v as keyof typeof p.types] ?? v;
	return (
		<Row
			title={
				u.isOnboarded ? (
					<Link
						to="/$locale/user/$id"
						params={{ locale, id: u.id }}
						className="hover:text-primary"
					>
						{u.name ?? u.id}
					</Link>
				) : (
					(u.name ?? u.id)
				)
			}
			meta={
				<>
					<p className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge hot={u.isOnboarded}>
							{u.isOnboarded ? label(u.userType) : t.incomplete}
						</Badge>
						<span>
							{t.joined} {day(u.createdAt, locale)}
						</span>
						{u.suspension && (
							<Badge hot>
								{t.suspended}{" "}
								{u.suspension.endsAt
									? `${t.suspendedUntil} ${day(u.suspension.endsAt, locale)}`
									: t.suspendedIndefinitely}
							</Badge>
						)}
					</p>
					<p className={mono}>{u.id}</p>
				</>
			}
			aside={
				<>
					{u.isOnboarded && !u.suspension && (
						<RoleSelect
							u={u}
							busy={busy}
							types={types}
							label={label}
							roleLabel={p.roleLabel}
							onRetype={onRetype}
						/>
					)}
					{u.suspension ? (
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={onReinstate}
						>
							{t.reinstate}
						</Button>
					) : (
						<SuspendForm t={t} busy={busy} onSuspend={onSuspend} />
					)}
				</>
			}
		>
			{u.suspension && (
				<p className="border-l-2 border-hair pl-3 whitespace-pre-wrap text-[14px]">
					{u.suspension.reason}
				</p>
			)}
		</Row>
	);
}

function RoleSelect({
	u,
	busy,
	types,
	label,
	roleLabel,
	onRetype,
}: {
	u: AdminUserDTO;
	busy: boolean;
	types: readonly string[];
	label: (v: string) => string;
	roleLabel: string;
	onRetype: (userType: string) => void;
}) {
	return (
		<label className="flex items-center gap-2 text-[13px]">
			<span className="text-muted-foreground">{roleLabel}</span>
			<select
				className="h-8 rounded-md border border-hair px-2 bg-background"
				value={u.userType}
				disabled={busy}
				onChange={(e) => onRetype(e.target.value)}
			>
				{types.map((v) => (
					<option key={v} value={v}>
						{label(v)}
					</option>
				))}
			</select>
		</label>
	);
}

function SuspendForm({
	t,
	busy,
	onSuspend,
}: {
	t: T;
	busy: boolean;
	onSuspend: (reason: string, endsAt: string | null) => void;
}) {
	const [open, setOpen] = useState(false),
		[reason, setReason] = useState(""),
		[until, setUntil] = useState(""),
		id = useId();
	if (!open)
		return (
			<Button
				size="sm"
				variant="destructive"
				disabled={busy}
				onClick={() => setOpen(true)}
			>
				{t.suspend}
			</Button>
		);
	return (
		<form
			className="space-y-2 w-full text-[13px] sm:w-72"
			onSubmit={(e) => {
				e.preventDefault();
				onSuspend(
					reason.trim(),
					until ? new Date(`${until}T00:00:00.000Z`).toISOString() : null,
				);
			}}
		>
			<label htmlFor={`${id}-reason`} className="block text-muted-foreground">
				{t.suspendReason}
			</label>
			<textarea
				id={`${id}-reason`}
				className={`${fieldClass} min-h-16 text-foreground`}
				required
				minLength={3}
				maxLength={500}
				value={reason}
				onChange={(e) => setReason(e.target.value)}
			/>
			<label htmlFor={`${id}-until`} className="block text-muted-foreground">
				{t.suspendUntil}
			</label>
			<input
				id={`${id}-until`}
				type="date"
				className={`${fieldClass} h-9 text-foreground`}
				value={until}
				onChange={(e) => setUntil(e.target.value)}
			/>
			<div className="flex gap-2">
				<Button
					type="submit"
					size="sm"
					variant="destructive"
					disabled={busy || reason.trim().length < 3}
				>
					{t.suspendConfirm}
				</Button>
				<Button
					type="button"
					size="sm"
					variant="outline"
					onClick={() => setOpen(false)}
				>
					{t.cancel}
				</Button>
			</div>
		</form>
	);
}

export function VerificationRow({
	v,
	locale,
	t,
	busy,
	onDecide,
}: {
	v: { id: string; name: string | null; userType: string; createdAt: string };
	locale: Locale;
	t: T;
	busy: boolean;
	onDecide: (decision: "APPROVED" | "REJECTED") => void;
}) {
	const p = profileMessages[locale];
	return (
		<Row
			title={
				<Link
					to="/$locale/user/$id"
					params={{ locale, id: v.id }}
					className="hover:text-primary"
				>
					{v.name ?? v.id}
				</Link>
			}
			meta={
				<>
					<p className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge hot>
							{p.types[v.userType as keyof typeof p.types] ?? v.userType}
						</Badge>
						<span>
							{t.joined} {day(v.createdAt, locale)}
						</span>
					</p>
					<p className={mono}>{v.id}</p>
				</>
			}
			aside={
				<div className="flex gap-2">
					<Button
						size="sm"
						disabled={busy}
						onClick={() => onDecide("APPROVED")}
					>
						{t.approve}
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={busy}
						onClick={() => onDecide("REJECTED")}
					>
						{t.decline}
					</Button>
				</div>
			}
		/>
	);
}
