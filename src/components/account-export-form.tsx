import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	accountExportStatus,
	requestAccountExport,
} from "../lib/account-export";
import {
	type AccountExportStatus,
	exportDownloadPath,
} from "../lib/account-export-contract";
import { accountExportMessages } from "../lib/account-export-messages";
import { SettingsSection } from "./settings";
import { Button } from "./ui/button";

const queryKey = ["account-export"] as const;
const inProgress = (status?: AccountExportStatus) =>
	status?.state === "QUEUED" || status?.state === "RUNNING";

export function AccountExportForm({ locale }: { locale: "fr" | "en" }) {
	const t = accountExportMessages[locale];
	const queryClient = useQueryClient();
	const format = (value: string) =>
		new Intl.DateTimeFormat(locale, {
			dateStyle: "long",
			timeStyle: "short",
		}).format(new Date(value));
	const status = useQuery({
		queryKey,
		queryFn: async () => {
			const result = await accountExportStatus();
			if (!result.ok) throw new Error("Export status unavailable");
			return result.value;
		},
		staleTime: 0,
		gcTime: 0,
		refetchInterval: (query) => (inProgress(query.state.data) ? 5000 : false),
	});
	const mutation = useMutation({
		retry: false,
		mutationFn: async () => {
			const result = await requestAccountExport({ data: {} });
			if (!result.ok) throw new Error("Export unavailable");
			return result.value;
		},
		onSuccess: (value) => queryClient.setQueryData(queryKey, value),
	});
	const current = status.data;
	const blocked =
		inProgress(current) ||
		Boolean(current?.nextAllowedAt) ||
		mutation.isPending;
	return (
		<SettingsSection title={t.title}>
			<p className="leading-relaxed text-muted-foreground">{t.description}</p>
			<div aria-live="polite" className="space-y-2">
				{inProgress(current) && <p>{t.queued}</p>}
				{current?.state === "READY" && current.id && (
					<>
						<p>{t.ready}</p>
						<Button asChild variant="outline">
							<a href={exportDownloadPath(current.id)} rel="noreferrer">
								{t.download}
							</a>
						</Button>
						{current.expiresAt && (
							<p className="text-[13px] text-muted-foreground">
								{t.availableUntil} {format(current.expiresAt)}
							</p>
						)}
					</>
				)}
				{current?.state === "FAILED" && <p>{t.failed}</p>}
				{current?.state === "EXPIRED" && <p>{t.expired}</p>}
				{current?.limited && <p>{t.limited}</p>}
				{current?.nextAllowedAt && !inProgress(current) && (
					<p className="text-[13px] text-muted-foreground">
						{t.nextAllowed} {format(current.nextAllowedAt)}
					</p>
				)}
				{(mutation.isError || status.isError) && (
					<p role="alert" className="text-red-500">
						{t.error}
					</p>
				)}
			</div>
			<Button
				type="button"
				disabled={blocked || status.isPending}
				onClick={() => mutation.mutate()}
			>
				{mutation.isPending ? t.pending : t.request}
			</Button>
		</SettingsSection>
	);
}
