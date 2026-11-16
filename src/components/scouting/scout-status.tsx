import type { Locale } from "../../lib/messages";
import { scoutStatusMessages } from "../../lib/scouting-messages";

export function ScoutStatus({
	state,
	locale,
}: {
	state: "pending" | "rejected";
	locale: Locale;
}) {
	const t = scoutStatusMessages[locale];
	return (
		<div
			role="status"
			data-testid={`scout-${state}`}
			className="rounded-md border border-hair px-4 py-3 text-sm"
		>
			<p className="font-semibold text-foreground">{t[state].title}</p>
			<p className="mt-1 text-muted-foreground">{t[state].body}</p>
			<a
				className="inline-block mt-2 underline text-primary"
				href={`/${locale}/contact`}
			>
				{t.contact}
			</a>
		</div>
	);
}
