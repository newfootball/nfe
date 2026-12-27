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
import { Icon } from "../home/icon";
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
		[details, setDetails] = useState(""),
		[open, setOpen] = useState(false);
	const change = useMutation({
		mutationFn: async (reason: Reason) => {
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
		box = compact ? "text-[12.5px]" : "rounded border mt-6 p-4",
		panel = compact ? "contents" : "mt-6";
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
		<div className={panel} data-testid={`report-${target.type.toLowerCase()}`}>
			{compact ? (
				<button
					type="button"
					aria-expanded={open}
					aria-controls={`${formId}-form`}
					aria-label={title}
					onClick={() => setOpen(!open)}
					className={`inline-flex items-center gap-1 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary hover:text-foreground ${open ? "text-foreground" : "text-muted-foreground"}`}
				>
					<Icon name="flag" className="size-3.5" />
					{t.reportShort}
				</button>
			) : (
				<Button
					type="button"
					variant="outline"
					size="sm"
					aria-expanded={open}
					aria-controls={`${formId}-form`}
					onClick={() => setOpen(!open)}
				>
					<Icon name="flag" />
					{title}
				</Button>
			)}
			<div
				id={`${formId}-form`}
				hidden={!open}
				className={`space-y-4${compact ? " basis-full" : " mt-4 rounded border p-4"}`}
			>
				{change.isSuccess ? (
					<p role="status">
						{change.data.created
							? t.sent
							: change.data.limited
								? m.limited
								: t.duplicate}
					</p>
				) : (
					<>
						<label className="block" htmlFor={`${formId}-details`}>
							{m.details}
						</label>
						<textarea
							id={`${formId}-details`}
							className="block w-full rounded border p-2 bg-background"
							rows={2}
							maxLength={2000}
							value={details}
							onChange={(e) => setDetails(e.target.value)}
						/>
						<fieldset disabled={change.isPending}>
							<legend className="mb-2">{m.reason}</legend>
							<div className="flex flex-wrap gap-2">
								{SIGNAL_REASONS.map((reason) => (
									<Button
										key={reason}
										type="button"
										variant="outline"
										size="sm"
										onClick={() => change.mutate(reason)}
									>
										{m.reasons[reason]}
									</Button>
								))}
							</div>
						</fieldset>
						{change.isError && (
							<p role="alert">{t.errors[errorKey(change.error)]}</p>
						)}
					</>
				)}
			</div>
		</div>
	);
}
