import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Locale } from "../../lib/messages";
import { messagingKey } from "../../lib/messaging";
import type { MessagingResult } from "../../lib/messaging-contract";
import { messagingMessages } from "../../lib/messaging-messages";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

export function DeleteConfirm({
	ownerId,
	locale,
	prompt,
	run,
	onDeleted,
	onClose,
	className,
}: {
	ownerId: string;
	locale: Locale;
	prompt: string;
	run: () => Promise<MessagingResult<{ ownerId: string }>>;
	onDeleted?: () => void;
	onClose: () => void;
	className?: string;
}) {
	const t = messagingMessages[locale],
		client = useQueryClient();
	const removal = useMutation({
		mutationFn: async () => {
			const r = await run();
			if (!r.ok) throw new Error(r.error);
			if (r.value.ownerId !== ownerId) throw new Error("unauthorized");
		},
		onSuccess: async () => {
			onDeleted?.();
			await client.invalidateQueries({ queryKey: messagingKey(ownerId) });
			onClose();
		},
	});
	return (
		<div className={cn("flex flex-col gap-2 text-[13px]", className)}>
			<p>{prompt}</p>
			<div className="flex gap-2">
				<Button
					size="sm"
					variant="destructive"
					disabled={removal.isPending}
					onClick={() => removal.mutate()}
				>
					{t.remove}
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={removal.isPending}
					onClick={onClose}
				>
					{t.cancel}
				</Button>
			</div>
			{removal.isError && (
				<p role="alert" className="text-destructive">
					{t.removeError}
				</p>
			)}
		</div>
	);
}
