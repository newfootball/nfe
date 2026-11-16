import { consentMessages } from "../lib/consent-messages";
import type { Locale } from "../lib/messages";
import { Button } from "./ui/button";

export type ReplayChoice = "granted" | "denied";

export default function ReplayConsentBanner({
	locale,
	onDecide,
}: {
	locale: Locale;
	onDecide: (choice: ReplayChoice) => void;
}) {
	const t = consentMessages[locale];
	return (
		<section
			aria-labelledby="replay-consent-title"
			className="fixed inset-x-4 bottom-24 z-50 max-w-lg rounded-lg border border-border mx-auto p-4 bg-background shadow-lg sm:bottom-4"
		>
			<h2 id="replay-consent-title" className="font-semibold">
				{t.title}
			</h2>
			<p className="mt-1 text-sm text-muted-foreground">
				{t.body}{" "}
				<a href={`/${locale}/cookies`} className="underline underline-offset-4">
					{t.more}
				</a>
			</p>
			<div className="grid grid-cols-2 gap-2 mt-3">
				<Button
					variant="outline"
					type="button"
					onClick={() => onDecide("denied")}
				>
					{t.refuse}
				</Button>
				<Button
					variant="outline"
					type="button"
					onClick={() => onDecide("granted")}
				>
					{t.accept}
				</Button>
			</div>
		</section>
	);
}
