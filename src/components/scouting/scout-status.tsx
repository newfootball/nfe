import type { Locale } from "../../lib/messages";

export const scoutStatusMessages = {
	fr: {
		pending: {
			title: "Vérification en cours",
			body: "Votre compte recruteur ou club est en cours de vérification par notre équipe. La recherche de joueurs sera disponible dès sa validation.",
		},
		rejected: {
			title: "Vérification refusée",
			body: "Votre compte n'a pas pu être vérifié, la recherche de joueurs reste fermée. Contactez-nous pour en savoir plus.",
		},
		contact: "Nous contacter",
	},
	en: {
		pending: {
			title: "Verification in progress",
			body: "Our team is reviewing your recruiter or club account. Player search opens once it is approved.",
		},
		rejected: {
			title: "Verification declined",
			body: "Your account could not be verified, so player search stays closed. Contact us to learn more.",
		},
		contact: "Contact us",
	},
} as const;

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
