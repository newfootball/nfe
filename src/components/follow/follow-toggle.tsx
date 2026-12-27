import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSignInFor } from "../../lib/auth-intent-hooks";
import {
	followOptions,
	followRowOptions,
	setFollowing,
} from "../../lib/follow";
import { followMessages } from "../../lib/follow-messages";
import type { Locale } from "../../lib/messages";
import { cn } from "../../lib/utils";
import { Icon } from "../home/icon";
import { Button } from "../ui/button";

export function FollowToggle({
	id,
	name,
	locale,
	compact = false,
	className,
}: {
	id: string;
	name: string;
	locale: Locale;
	compact?: boolean;
	className?: string;
}) {
	const t = followMessages[locale],
		client = useQueryClient(),
		signInFor = useSignInFor(locale),
		options = followRowOptions(id),
		row = useQuery(options).data;
	const change = useMutation({
		mutationFn: async (following: boolean) => {
			const r = await setFollowing({ data: { id, following } });
			if (!r.ok) throw new Error(r.error);
			return r.value.state;
		},
		onMutate: async (following) => {
			await client.cancelQueries({ queryKey: options.queryKey });
			const previous = client.getQueryData(options.queryKey);
			if (previous)
				client.setQueryData(options.queryKey, { ...previous, following });
			return previous;
		},
		onError: (_error, _following, previous) => {
			if (
				previous &&
				client.getQueryData(options.queryKey)?.viewerId === previous.viewerId
			)
				client.setQueryData(options.queryKey, previous);
		},
		onSuccess: (state) => {
			if (client.getQueryData(options.queryKey)?.viewerId !== state.viewerId)
				return;
			client.setQueryData(options.queryKey, {
				viewerId: state.viewerId,
				following: state.following,
			});
			client.setQueryData(followOptions(id).queryKey, state);
		},
		// Rows stay in place, so a mistaken tap can be undone where it happened.
		onSettled: () =>
			Promise.all(
				[["follows", "own"], ["explore"]].map((queryKey) =>
					client.invalidateQueries({ queryKey, refetchType: "none" }),
				),
			),
	});
	if (!row || row.viewerId === id) return null;
	const { viewerId, following } = row;
	return (
		<div className={cn("flex shrink-0 flex-col items-end gap-1", className)}>
			<Button
				size="sm"
				variant={following ? "outline" : "default"}
				disabled={change.isPending}
				aria-pressed={viewerId ? following : undefined}
				aria-label={t.followPerson(name)}
				onClick={() =>
					viewerId
						? change.mutate(!following)
						: void signInFor("follow", id, `/${locale}/user/${id}`, false)
				}
			>
				<Icon name={following ? "check" : "plus"} strokeWidth={1.75} />
				<span className={compact ? "max-sm:hidden" : undefined}>
					{following ? t.followed : t.follow}
				</span>
			</Button>
			{change.isError && (
				<small role="alert" className="text-[11px] text-destructive">
					{t.rowError}
				</small>
			)}
		</div>
	);
}
