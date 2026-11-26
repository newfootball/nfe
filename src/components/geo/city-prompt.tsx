import { Link } from "@tanstack/react-router";
import { geoMessages } from "../../lib/geo-messages";
import type { Locale } from "../../lib/messages";

export function CityPrompt({ locale }: { locale: Locale }) {
	const t = geoMessages[locale].prompt;
	return (
		<div
			role="status"
			data-testid="city-prompt"
			className="rounded-md border border-hair px-4 py-3 text-sm"
		>
			<p className="font-semibold text-foreground">{t.title}</p>
			<p className="mt-1 text-muted-foreground">{t.body}</p>
			<Link
				to="/$locale/profile/edit-user"
				params={{ locale }}
				className="inline-block mt-2 underline text-primary"
			>
				{t.action}
			</Link>
		</div>
	);
}
