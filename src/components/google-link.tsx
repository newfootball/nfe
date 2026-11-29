import { useMutation } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { removeGoogleLink } from "../lib/oauth-link";
import { recoveryMessages } from "../lib/recovery-messages";
import { cn } from "../lib/utils";
import { Field, GoogleMark, Notice } from "./auth-shell";
import { SettingsSection, Status } from "./settings";
import { Button, buttonVariants } from "./ui/button";

export type GoogleLinkOutcome = "linked" | "failed" | "taken" | "occupied";
export function GoogleLink({
	locale,
	linked,
	hasPassword,
	outcome,
}: {
	locale: "fr" | "en";
	linked: boolean;
	hasPassword: boolean;
	outcome?: GoogleLinkOutcome;
}) {
	const t = recoveryMessages[locale];
	const router = useRouter();
	const unlink = useMutation({
		retry: false,
		mutationFn: async () => {
			const result = await removeGoogleLink({ data: {} });
			if (!result.ok) throw new Error("Unlink unavailable");
		},
		onSuccess: () => router.invalidate(),
	});
	const notice = {
		linked: t.googleLinkDone,
		failed: t.googleLinkFailed,
		taken: t.googleTaken,
		occupied: t.googleOccupied,
	};
	return (
		<SettingsSection title={t.googleTitle}>
			<Status on={linked}>
				<GoogleMark />
				{linked ? t.googleLinked : t.googleNotLinked}
			</Status>
			{unlink.isSuccess ? (
				<Notice>{t.googleUnlinkDone}</Notice>
			) : (
				outcome && (
					<Notice tone={outcome === "linked" ? "info" : "alert"}>
						{notice[outcome]}
					</Notice>
				)
			)}
			{unlink.isError && <Notice tone="alert">{t.googleUnlinkFailed}</Notice>}
			{linked ? (
				<>
					{!hasPassword && (
						<p className="text-[13px] text-muted-foreground">
							{t.googleNeedsPassword}
						</p>
					)}
					<Button
						type="button"
						variant="outline"
						disabled={!hasPassword || unlink.isPending}
						onClick={() => unlink.mutate()}
					>
						{t.googleUnlink}
					</Button>
				</>
			) : !hasPassword ? (
				<p className="text-[13px] text-muted-foreground">
					{t.googleLinkNeedsPassword}
				</p>
			) : (
				<form
					method="post"
					action="/oauth/google"
					className="space-y-4 max-w-sm"
				>
					<input type="hidden" name="locale" value={locale} />
					<input type="hidden" name="intent" value="link" />
					<p className="leading-relaxed text-[13px] text-muted-foreground">
						{t.googleLinkPasswordHint}
					</p>
					<Field
						locale={locale}
						label={t.googleLinkPassword}
						name="password"
						type="password"
						autoComplete="current-password"
						required
						maxLength={256}
					/>
					<button
						className={cn(buttonVariants({ variant: "outline" }))}
						type="submit"
					>
						<GoogleMark />
						{t.googleLink}
					</button>
				</form>
			)}
		</SettingsSection>
	);
}
