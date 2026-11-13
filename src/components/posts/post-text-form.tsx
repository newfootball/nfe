import { useMutation } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { Locale } from "../../lib/messages";
import { savePostText } from "../../lib/post-text";
import { invalidatePostText } from "../../lib/post-text-cache";
import type { OwnPost, PostTextError } from "../../lib/post-text-contract";
import { EditPostTextSchema } from "../../lib/post-text-input";
import { postTextMessages } from "../../lib/post-text-messages";
import {
	fieldClass,
	labelClass,
	PostStatusLabel,
	SettingsSection,
} from "../settings";
import { Button } from "../ui/button";
export function PostTextForm({
	post,
	locale,
}: {
	post: OwnPost;
	locale: Locale;
}) {
	const router = useRouter(),
		{ queryClient } = router.options.context!,
		t = postTextMessages[locale];
	const [error, setError] = useState<PostTextError | null>(null),
		[saved, setSaved] = useState(false);
	const mutation = useMutation({
		mutationFn: savePostText,
		onSuccess: async (result) => {
			if (!result.ok) {
				setError(result.error);
				return;
			}
			setSaved(true);
			await invalidatePostText(queryClient);
			await router.invalidate({ sync: true });
		},
		onError: () => setError("unavailable"),
	});
	return (
		<SettingsSection title={t.text}>
			<form
				key={post.revision}
				className="space-y-4"
				onSubmit={(event) => {
					event.preventDefault();
					setError(null);
					setSaved(false);
					const form = new FormData(event.currentTarget);
					const parsed = EditPostTextSchema.safeParse({
						id: post.id,
						expectedRevision: post.revision,
						title: form.get("title"),
						description: form.get("description"),
					});
					if (!parsed.success) {
						setError("invalid");
						return;
					}
					mutation.mutate({ data: parsed.data });
				}}
			>
				<PostStatusLabel published={post.status === "PUBLISHED"}>
					{t.statuses[post.status ?? "legacy"]}
				</PostStatusLabel>
				<div className="space-y-1.5">
					<label htmlFor="post-text-title" className={labelClass}>
						{t.title}
					</label>
					<input
						id="post-text-title"
						className={`${fieldClass} h-11`}
						name="title"
						required
						maxLength={200}
						defaultValue={post.title}
						disabled={mutation.isPending}
					/>
				</div>
				<div className="space-y-1.5">
					<label htmlFor="post-text-description" className={labelClass}>
						{t.description}
					</label>
					<textarea
						id="post-text-description"
						className={`${fieldClass} min-h-40 py-2.5 leading-relaxed`}
						name="description"
						maxLength={10000}
						defaultValue={post.description}
						disabled={mutation.isPending}
					/>
				</div>
				{error && (
					<p role="alert" className="text-red-500">
						{t.errors[error]}
					</p>
				)}
				{saved && (
					<p role="status" className="text-muted-foreground">
						{t.saved}
					</p>
				)}
				<div className="flex flex-wrap gap-3">
					<Button type="submit" disabled={mutation.isPending}>
						{mutation.isPending ? t.saving : t.save}
					</Button>
					{error === "conflict" && (
						<Button
							type="button"
							variant="outline"
							onClick={() => router.invalidate({ sync: true })}
						>
							{t.reload}
						</Button>
					)}
				</div>
			</form>
		</SettingsSection>
	);
}
