import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Locale } from "../../lib/messages";
import { blockedAccountsOptions, setBlocked } from "../../lib/safety";
import { safetyMessages } from "../../lib/safety-messages";
import { SettingsSection } from "../settings";
import { Button } from "../ui/button";

export function BlockedAccounts({ locale }: { locale: Locale }) {
	const t = safetyMessages[locale],
		client = useQueryClient(),
		options = blockedAccountsOptions(),
		query = useInfiniteQuery(options);
	const unblock = useMutation({
		mutationFn: async (id: string) => {
			const r = await setBlocked({ data: { id, blocked: false } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		onSettled: async () => {
			await Promise.all(
				["blocks", "follows", "feed", "explore", "messages"].map((key) =>
					client.invalidateQueries({ queryKey: [key] }),
				),
			);
		},
	});
	const accounts = query.data?.pages.flatMap((p) => p.accounts) ?? [];
	return (
		<SettingsSection title={t.blockedTitle}>
			<p className="leading-relaxed text-[13px] text-muted-foreground">
				{t.blockedIntro}
			</p>
			{query.isPending && (
				<p role="status" className="text-[13px] text-muted-foreground">
					{t.loading}
				</p>
			)}
			{query.isError && (
				<p role="alert" className="flex items-center gap-3 text-[13px]">
					{t.loadError}
					<Button size="sm" variant="outline" onClick={() => query.refetch()}>
						{t.retry}
					</Button>
				</p>
			)}
			{query.isSuccess && !accounts.length && (
				<p className="text-[13px] text-muted-foreground">{t.blockedEmpty}</p>
			)}
			{accounts.length > 0 && (
				<ul className="divide-y divide-hair border-y border-hair">
					{accounts.map((a) => (
						<li
							key={a.id}
							data-blocked-id={a.id}
							className="flex items-center justify-between gap-3 py-2.5"
						>
							<span className="min-w-0">
								<Link
									to="/$locale/user/$id"
									params={{ locale, id: a.id }}
									className="block truncate text-[14px] hover:underline"
								>
									{a.name ?? t.anonymous}
								</Link>
								<span className="text-[12px] text-muted-foreground">
									{t.blockedSince}{" "}
									<time dateTime={a.createdAt}>
										{new Date(a.createdAt).toLocaleDateString(locale, {
											timeZone: "UTC",
										})}
									</time>
								</span>
							</span>
							<Button
								size="sm"
								variant="outline"
								disabled={unblock.isPending}
								onClick={() => unblock.mutate(a.id)}
							>
								{t.unblock}
							</Button>
						</li>
					))}
				</ul>
			)}
			{query.hasNextPage && (
				<Button
					size="sm"
					variant="ghost"
					disabled={query.isFetchingNextPage}
					onClick={() => query.fetchNextPage()}
				>
					{t.more}
				</Button>
			)}
			{unblock.isError && (
				<p role="alert" className="text-[13px]">
					{t.blockError}
				</p>
			)}
		</SettingsSection>
	);
}
