import { useMutation } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useId } from "react";
import type { Locale } from "../../lib/messages";
import { saveAvailability } from "../../lib/profile";
import { hasLevel, type PublicProfile } from "../../lib/profile-contract";
import { profileMessages } from "../../lib/profile-messages";
import { cn } from "../../lib/utils";

export function AvailabilityToggle({
	profile,
	locale,
}: {
	profile: PublicProfile;
	locale: Locale;
}) {
	const t = profileMessages[locale],
		id = useId(),
		router = useRouter();
	const change = useMutation({
		mutationFn: async (isOpen: boolean) => {
			const r = await saveAvailability({ data: { isOpen } });
			if (!r.ok) throw new Error(t.errors[r.error]);
		},
		onSuccess: () => router.invalidate(),
	});
	if (!hasLevel(profile.userType)) return null;
	const on = change.isPending ? change.variables : profile.isOpen;
	return (
		<div className="space-y-2">
			<button
				type="button"
				role="switch"
				aria-checked={on}
				aria-labelledby={`${id}-label`}
				aria-describedby={`${id}-hint`}
				disabled={change.isPending}
				onClick={() => change.mutate(!on)}
				className="flex items-center justify-between gap-4 w-full rounded-md border border-hair px-4 py-3 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-ring hover:bg-muted/40"
			>
				<span>
					<span id={`${id}-label`} className="block font-medium text-[14.5px]">
						{profile.userType === "CLUB" ? t.recruiting : t.open}
					</span>
					<span
						id={`${id}-hint`}
						className="block text-[13px] text-muted-foreground"
					>
						{t.openHint}
					</span>
				</span>
				<span
					aria-hidden="true"
					className={cn(
						"flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 transition-colors",
						on ? "border-primary bg-primary" : "border-hair bg-muted",
					)}
				>
					<span
						className={cn(
							"size-4.5 rounded-full transition-transform",
							on
								? "translate-x-5 bg-primary-foreground"
								: "bg-muted-foreground",
						)}
					/>
				</span>
			</button>
			{change.isError && (
				<p role="alert" className="text-sm text-destructive">
					{change.error.message}
				</p>
			)}
		</div>
	);
}
