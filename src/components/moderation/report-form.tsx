import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { useId, useState } from "react";
import { getSession } from "../../lib/auth";
import type { Locale } from "../../lib/messages";
import { reportPost } from "../../lib/moderation";
import { SIGNAL_REASONS } from "../../lib/moderation-input";
import { moderationMessages } from "../../lib/moderation-messages";
import { reportContent } from "../../lib/safety";
import type { ContentReportTarget } from "../../lib/safety-input";
import { safetyMessages } from "../../lib/safety-messages";
import { Button } from "../ui/button";

export type ReportTarget = {
	type: "POST" | ContentReportTarget;
	id: string;
};
type Reason = (typeof SIGNAL_REASONS)[number];
type ErrorKey = keyof (typeof safetyMessages)["fr"]["errors"];
const errorKey = (error: unknown): ErrorKey => {
	const reason = error instanceof Error ? error.message : "";
	return reason === "unauthorized" ||
		reason === "forbidden" ||
		reason === "invalid" ||
		reason === "origin"
		? reason
		: "unavailable";
};
export function reportSessionOptions() {
	return {
		queryKey: ["report-session"],
		queryFn: async ({ signal }: { signal: AbortSignal }) => {
			const r = await getSession({ signal });
			signal.throwIfAborted();
			return r.ok ? r.value : null;
		},
		staleTime: 60_000,
		retry: false,
	};
}
export function ReportForm({
	target,
	locale,
	compact = false,
}: {
	target: ReportTarget;
	locale: Locale;
	compact?: boolean;
}) {
	const t = safetyMessages[locale],
		m = moderationMessages[locale],
		formId = useId(),
		pathname = useLocation({ select: (l) => l.pathname }),
		session = useQuery(reportSessionOptions()),
		[reason, setReason] = useState<Reason>("INAPPROPRIATE"),
		[details, setDetails] = useState("");
	const change = useMutation({
		mutationFn: async () => {
			const r =
				target.type === "POST"
					? await reportPost({ data: { postId: target.id, reason, details } })
					: await reportContent({
							data: {
								targetType: target.type,
								targetId: target.id,
								reason,
								details,
							},
						});
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
	});
	const title = t.reportTitles[target.type],
		box = compact ? "text-[12.5px]" : "rounded border mt-6 p-4";
	if (session.isPending) return null;
	if (!session.data)
		return compact ? null : (
			<p className={box} data-testid="report-sign-in">
				<Link
					to="/$locale/sign-in"
					params={{ locale }}
					search={{ returnTo: pathname }}
					className="underline underline-offset-4"
				>
					{t.signIn}
				</Link>
			</p>
		);
	return (
		<details
			className={box}
			data-testid={`report-${target.type.toLowerCase()}`}
		>
			<summary
				className={
					compact ? "text-muted-foreground cursor-pointer" : "cursor-pointer"
				}
				aria-label={title}
			>
				{compact ? t.reportShort : title}
			</summary>
			<form
				className="space-y-4 mt-4"
				onSubmit={(e) => {
					e.preventDefault();
					change.mutate();
				}}
			>
				<label className="block" htmlFor={`${formId}-reason`}>
					{m.reason}
				</label>
				<select
					id={`${formId}-reason`}
					className="block rounded border p-2 bg-background"
					value={reason}
					onChange={(e) => setReason(e.target.value as Reason)}
				>
					{SIGNAL_REASONS.map((r) => (
						<option key={r} value={r}>
							{m.reasons[r]}
						</option>
					))}
				</select>
				<label className="block" htmlFor={`${formId}-details`}>
					{m.details}
				</label>
				<textarea
					id={`${formId}-details`}
					className="block w-full rounded border p-2 bg-background"
					maxLength={2000}
					value={details}
					onChange={(e) => setDetails(e.target.value)}
				/>
				<Button
					size={compact ? "sm" : "default"}
					disabled={change.isPending || change.isSuccess}
					type="submit"
				>
					{m.send}
				</Button>
				{change.isError && (
					<p role="alert">{t.errors[errorKey(change.error)]}</p>
				)}
				{change.isSuccess && (
					<p role="status">
						{change.data.created
							? t.sent
							: change.data.limited
								? m.limited
								: t.duplicate}
					</p>
				)}
			</form>
		</details>
	);
}
