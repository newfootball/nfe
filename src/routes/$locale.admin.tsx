import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	stripSearchParams,
	useRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { AccountDeletionRecovery } from "../components/account-deletion-form";
import {
	AdminStats,
	AdminTabs,
	ContentReportRow,
	PostRow,
	ReportRow,
	StatusFilter,
	VerificationRow,
} from "../components/admin/admin-panels";
import { UserRow } from "../components/admin/admin-users";
import { fieldClass, SettingsHeader } from "../components/settings";
import { Button } from "../components/ui/button";
import type {
	ReinstateInput,
	SuspendInput,
} from "../lib/account-suspension-contract";
import { messages, otherLocale } from "../lib/messages";
import {
	getAdminPage,
	getModerationDashboard,
	moderatePost,
	moderateReport,
	reinstateUser,
	suspendUser,
} from "../lib/moderation";
import {
	type AdminViewInput,
	AdminViewSchema,
	type DecisionInput,
	POST_STATUSES,
	type PostDecisionInput,
	SIGNAL_STATUSES,
} from "../lib/moderation-input";
import { moderationMessages } from "../lib/moderation-messages";
import { titleHead } from "../lib/page-title";
import {
	decideScoutVerification,
	getVerifications,
	updateUserType,
} from "../lib/profile";
import { USER_TYPES } from "../lib/profile-contract";
import type {
	UserTypeChange,
	VerificationDecision,
} from "../lib/profile-input";
import { moderateContentReport } from "../lib/safety";
import type { ContentDecisionInput } from "../lib/safety-input";
import { safetyMessages } from "../lib/safety-messages";

export const Route = createFileRoute("/$locale/admin")({
	validateSearch: (v: Record<string, unknown>): AdminViewInput =>
		AdminViewSchema.parse({
			kind: v.kind ?? "reports",
			q: v.q ?? "",
			status: v.status ?? "PENDING",
			cursor: v.cursor ?? null,
		}),
	search: {
		middlewares: [
			stripSearchParams<AdminViewInput>({
				kind: "reports",
				q: "",
				status: "PENDING",
				cursor: null,
			}),
		],
	},
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const summary = await getModerationDashboard();
		if (!summary.ok) return { ok: false as const };
		if (deps.kind === "accounts")
			return {
				ok: true as const,
				summary: summary.value,
				page: null,
				verifications: null,
			};
		if (deps.kind === "verifications") {
			const queue = await getVerifications();
			return queue.ok
				? {
						ok: true as const,
						summary: summary.value,
						page: null,
						verifications: queue.value,
					}
				: { ok: false as const };
		}
		const page = await getAdminPage({ data: { ...deps, kind: deps.kind } });
		return page.ok
			? {
					ok: true as const,
					summary: summary.value,
					page: page.value,
					verifications: null,
				}
			: { ok: false as const };
	},
	staleTime: 0,
	gcTime: 0,
	headers: () => ({ "Cache-Control": "private, no-store", Vary: "Cookie" }),
	head: ({ match, params }) => titleHead(match, params.locale, "admin"),
	component: Page,
});

function useAdminMutation<I>(run: (data: I) => Promise<{ ok: boolean }>) {
	const router = useRouter(),
		qc = useQueryClient();
	return useMutation({
		mutationFn: async (data: I) => {
			const r = await run(data);
			if (!r.ok) throw new Error("Admin operation failed");
			return r;
		},
		onSuccess: async () => {
			// Cancel in-flight public reads before removing cached parents across both locales.
			await qc.cancelQueries();
			qc.clear();
			await router.invalidate();
		},
	});
}

function Page() {
	const result = Route.useLoaderData(),
		{ locale } = Route.useRouteContext(),
		search = Route.useSearch(),
		router = useRouter(),
		t = moderationMessages[locale],
		[q, setQ] = useState(search.q);
	const decision = useAdminMutation((data: DecisionInput) =>
		moderateReport({ data }),
	);
	const postDecision = useAdminMutation((data: PostDecisionInput) =>
		moderatePost({ data }),
	);
	const retype = useAdminMutation((data: UserTypeChange) =>
		updateUserType({ data }),
	);
	const verify = useAdminMutation((data: VerificationDecision) =>
		decideScoutVerification({ data }),
	);
	const suspend = useAdminMutation((data: SuspendInput) =>
		suspendUser({ data }),
	);
	const reinstate = useAdminMutation((data: ReinstateInput) =>
		reinstateUser({ data }),
	);
	const contentDecision = useAdminMutation((data: ContentDecisionInput) =>
		moderateContentReport({ data }),
	);
	if (!result.ok)
		return (
			<section className="space-y-6">
				<SettingsHeader eyebrow={t.eyebrow} title={t.admin} />
				<p role="alert">{t.denied}</p>
				<Link
					to="/$locale"
					params={{ locale }}
					className="text-[14px] underline-offset-2 hover:underline"
				>
					{t.back}
				</Link>
			</section>
		);
	const { summary, page, verifications } = result;
	const failed =
		decision.isError ||
		postDecision.isError ||
		retype.isError ||
		verify.isError ||
		suspend.isError ||
		reinstate.isError ||
		contentDecision.isError;
	const busy =
		decision.isPending ||
		postDecision.isPending ||
		retype.isPending ||
		verify.isPending ||
		suspend.isPending ||
		reinstate.isPending ||
		contentDecision.isPending;
	const empty =
		page &&
		!page.users.length &&
		!page.reports.length &&
		!page.posts.length &&
		!page.contentReports.length;
	return (
		<section className="space-y-6">
			<SettingsHeader eyebrow={t.eyebrow} title={t.admin}>
				<div className="flex flex-wrap gap-x-5 gap-y-2 mt-4 text-[13px] text-muted-foreground">
					<Link
						to="/$locale"
						params={{ locale }}
						className="hover:text-foreground"
					>
						{t.back}
					</Link>
					<Link
						to="/$locale/admin"
						params={{ locale: otherLocale(locale) }}
						search={search}
						className="hover:text-foreground"
					>
						{messages[locale].otherLanguage}
					</Link>
				</div>
			</SettingsHeader>
			<AdminStats summary={summary} locale={locale} t={t} />
			<AdminTabs locale={locale} current={search.kind} t={t} />
			{verifications ? (
				<div className="space-y-4">
					<p className="text-[14px] text-muted-foreground">
						{t.verificationsIntro}
					</p>
					{failed && (
						<p role="alert" className="text-[14px]">
							{t.error}
						</p>
					)}
					<div className="border-t border-hair">
						{verifications.map((v) => (
							<VerificationRow
								key={v.id}
								v={v}
								locale={locale}
								t={t}
								busy={busy}
								onDecide={(d) => verify.mutate({ id: v.id, decision: d })}
							/>
						))}
						{!verifications.length && (
							<p className="py-10 text-center text-[14px] text-muted-foreground">
								{t.empty}
							</p>
						)}
					</div>
				</div>
			) : search.kind === "accounts" ? (
				<div className="space-y-4">
					<p className="text-[14px] text-muted-foreground">{t.accountsIntro}</p>
					<AccountDeletionRecovery locale={locale} />
				</div>
			) : (
				<>
					<div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
						{(search.kind === "reports" || search.kind === "content") && (
							<StatusFilter
								locale={locale}
								search={search}
								statuses={SIGNAL_STATUSES}
								label={(s) =>
									s === "PENDING"
										? t.pending
										: s === "REVIEWED"
											? t.reviewed
											: t.dismissed
								}
							/>
						)}
						{search.kind === "posts" && (
							<StatusFilter
								locale={locale}
								search={search}
								statuses={POST_STATUSES}
								label={(s) => t.postStatuses[s]}
							/>
						)}
						<form
							key={search.kind}
							className="flex items-end gap-2 w-full sm:w-auto sm:ml-auto"
							onSubmit={(e) => {
								e.preventDefault();
								void router.navigate({
									to: "/$locale/admin",
									params: { locale },
									search: { ...search, q, cursor: null },
								});
							}}
						>
							<label className="block flex-1 min-w-0 text-[12px] text-muted-foreground">
								{search.kind === "users"
									? t.userSearch
									: search.kind === "posts"
										? t.postSearch
										: search.kind === "content"
											? safetyMessages[locale].contentSearch
											: t.reportSearch}
								<input
									className={`${fieldClass} h-9 w-full mt-1 text-foreground sm:w-60`}
									value={q}
									maxLength={search.kind === "users" ? 128 : 36}
									onChange={(e) => setQ(e.target.value)}
								/>
							</label>
							<Button type="submit" size="sm" variant="outline">
								{t.search}
							</Button>
						</form>
					</div>
					{failed && (
						<p
							role="alert"
							className="flex flex-wrap items-center gap-3 text-[14px]"
						>
							{t.error}
							<Button
								size="sm"
								variant="outline"
								onClick={() => router.invalidate()}
							>
								{t.search}
							</Button>
						</p>
					)}
					<div className="border-t border-hair">
						{page?.reports.map((r) => (
							<ReportRow
								key={r.id}
								r={r}
								locale={locale}
								t={t}
								busy={busy}
								onDecide={(operation) =>
									r.post &&
									decision.mutate({
										signalId: r.id,
										postId: r.postId,
										signalVersion: r.version,
										postVersion: r.post.version,
										operation,
									})
								}
							/>
						))}
						{page?.contentReports.map((r) => (
							<ContentReportRow
								key={r.id}
								r={r}
								locale={locale}
								t={t}
								busy={busy}
								onDecide={(operation) =>
									contentDecision.mutate({
										reportId: r.id,
										version: r.version,
										operation,
									})
								}
							/>
						))}
						{page?.posts.map((p) => (
							<PostRow
								key={p.id}
								p={p}
								locale={locale}
								t={t}
								busy={busy}
								onDecide={(operation) =>
									postDecision.mutate({
										postId: p.id,
										postVersion: p.version,
										operation,
									})
								}
							/>
						))}
						{page?.users.map((u) => (
							<UserRow
								key={u.id}
								u={u}
								locale={locale}
								t={t}
								busy={busy}
								types={USER_TYPES}
								onRetype={(userType) =>
									retype.mutate({
										id: u.id,
										userType: userType as UserTypeChange["userType"],
									})
								}
								onSuspend={(reason, endsAt) =>
									suspend.mutate({ userId: u.id, reason, endsAt })
								}
								onReinstate={() =>
									reinstate.mutate({ userId: u.id, reason: "" })
								}
							/>
						))}
						{empty && (
							<p className="py-10 text-center text-[14px] text-muted-foreground">
								{t.empty}
							</p>
						)}
					</div>
					<nav className="flex justify-between gap-4 text-[13px]">
						{search.cursor ? (
							<Link
								to="/$locale/admin"
								params={{ locale }}
								search={{ ...search, cursor: null }}
								className="hover:text-primary"
							>
								{t.first}
							</Link>
						) : (
							<span />
						)}
						{page?.nextCursor && (
							<Link
								to="/$locale/admin"
								params={{ locale }}
								search={{ ...search, cursor: page.nextCursor }}
								className="hover:text-primary"
							>
								{t.next}
							</Link>
						)}
					</nav>
				</>
			)}
		</section>
	);
}
