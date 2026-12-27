import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { Locale } from "../../lib/messages";
import { changePostStatus } from "../../lib/post-lifecycle";
import { lifecycleMessages } from "../../lib/post-lifecycle-messages";
import { clearPostLifecycleCache } from "../../lib/post-text-cache";
import type { OwnPost } from "../../lib/post-text-contract";
import { postTextMessages } from "../../lib/post-text-messages";
import { Button } from "../ui/button";

export function ArchivePost({
	post,
	locale,
}: {
	post: OwnPost;
	locale: Locale;
}) {
	const t = lifecycleMessages[locale],
		client = useQueryClient(),
		router = useRouter(),
		[confirm, setConfirm] = useState(false);
	const archive = useMutation({
		mutationFn: async () => {
			const r = await changePostStatus({
				data: {
					id: post.id,
					expectedRevision: post.revision,
					target: "ARCHIVED",
				},
			});
			if (!r.ok) throw new Error(postTextMessages[locale].errors[r.error]);
		},
		onSuccess: async () => {
			await clearPostLifecycleCache(client);
			await router.invalidate({ sync: true });
		},
	});
	if (!confirm)
		return (
			<button
				type="button"
				onClick={() => setConfirm(true)}
				className="text-[13px] text-muted-foreground transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-ring hover:text-primary"
			>
				{t.archive}
			</button>
		);
	return (
		<fieldset
			aria-label={t.confirmArchive}
			className="space-y-2 basis-full"
			disabled={archive.isPending}
		>
			<p className="text-[13px] text-muted-foreground">{t.archiveWarning}</p>
			<div className="flex flex-wrap gap-2">
				<Button size="sm" onClick={() => archive.mutate()}>
					{archive.isPending ? t.busy : t.confirmArchive}
				</Button>
				<Button size="sm" variant="outline" onClick={() => setConfirm(false)}>
					{t.cancel}
				</Button>
			</div>
			{archive.isError && (
				<p role="alert" className="text-[13px] text-destructive">
					{archive.error.message}
				</p>
			)}
		</fieldset>
	);
}
