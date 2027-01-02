import { Link } from "@tanstack/react-router";
import { type AdminAccountRef, accountLabel } from "../../lib/admin-names";
import type { Locale } from "../../lib/messages";
import type {
	AdminContentReportDTO,
	AdminDashboard,
	AdminPostDTO,
	ReportDTO,
} from "../../lib/moderation-contract";
import type { AdminViewInput } from "../../lib/moderation-input";
import { profileMessages } from "../../lib/profile-messages";
import { safetyMessages } from "../../lib/safety-messages";
import { cn } from "../../lib/utils";
import { MessagePicture } from "../messaging/message-image";
import { Button } from "../ui/button";
import { Badge, day, eyebrow, mono, Row, type T } from "./admin-ui";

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
		["content", "PENDING"],
		["posts", "PUBLISHED"],
		["users", "PENDING"],
		["verifications", "PENDING"],
		["accounts", "PENDING"],
	] as const;
	return (
		<nav
			aria-label={t.admin}
			className="overflow-x-auto overflow-y-hidden flex gap-6 border-b border-hair scrollbar-none"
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

function AccountLink({
	label,
	account,
	locale,
	t,
}: {
	label: string;
	account: AdminAccountRef;
	locale: Locale;
	t: T;
}) {
	const name = accountLabel(account, t.incomplete);
	return (
		<span>
			{label}{" "}
			{account.found ? (
				<Link
					to="/$locale/user/$id"
					params={{ locale, id: account.id }}
					className="text-foreground underline-offset-2 hover:underline"
				>
					{name}
				</Link>
			) : (
				<span className={mono}>{name}</span>
			)}
		</span>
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
						<AccountLink
							label={t.reporter}
							account={r.reporter}
							locale={locale}
							t={t}
						/>
						{r.post && (
							<AccountLink
								label={t.author}
								account={r.post.author}
								locale={locale}
								t={t}
							/>
						)}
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

export function ContentReportRow({
	r,
	locale,
	t,
	busy,
	onDecide,
}: {
	r: AdminContentReportDTO;
	locale: Locale;
	t: T;
	busy: boolean;
	onDecide: (operation: "review" | "dismiss" | "removeImage") => void;
}) {
	const s = safetyMessages[locale];
	return (
		<Row
			title={
				r.target.found ? (
					<Link
						to="/$locale/user/$id"
						params={{ locale, id: r.target.id }}
						className="hover:text-primary"
					>
						{s.targets[r.targetType]} · {accountLabel(r.target, t.incomplete)}
					</Link>
				) : (
					`${s.targets[r.targetType]} · ${accountLabel(r.target, t.incomplete)}`
				)
			}
			meta={
				<>
					<p className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge hot={r.status === "PENDING"}>{t.reasons[r.reason]}</Badge>
						<time dateTime={r.createdAt}>{day(r.createdAt, locale)}</time>
						{r.reporter && (
							<AccountLink
								label={t.reporter}
								account={r.reporter}
								locale={locale}
								t={t}
							/>
						)}
					</p>
					<p className={mono}>
						{r.targetType} {r.targetId} · {r.targetUserId} · {r.userId ?? "—"}
					</p>
				</>
			}
			aside={
				r.status === "PENDING"
					? (r.image
							? (["review", "removeImage", "dismiss"] as const)
							: (["review", "dismiss"] as const)
						).map((operation) => (
							<Button
								key={operation}
								size="sm"
								variant={operation === "review" ? "default" : "outline"}
								disabled={busy}
								onClick={() => onDecide(operation)}
							>
								{t[operation]}
							</Button>
						))
					: null
			}
		>
			{r.image && (
				<MessagePicture
					image={r.image}
					alt={t.reportedImage}
					locale={locale}
					className="w-fit"
				/>
			)}
			{r.excerpt && (
				<blockquote
					aria-label={s.excerpt}
					className="border-l-2 border-primary/40 pl-3 whitespace-pre-wrap text-[14px] text-muted-foreground"
				>
					{r.excerpt}
				</blockquote>
			)}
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
						<AccountLink
							label={t.author}
							account={p.author}
							locale={locale}
							t={t}
						/>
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
