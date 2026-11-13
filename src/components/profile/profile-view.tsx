import { canonicalImage } from "../../lib/media-contract";
import type { Locale } from "../../lib/messages";
import type { PublicProfile } from "../../lib/profile-contract";
import { positionMessages, profileMessages } from "../../lib/profile-messages";
import { FollowControls } from "../follow/follow-controls";
export function ProfileView({
	profile,
	locale,
}: {
	profile: PublicProfile;
	locale: Locale;
}) {
	const t = profileMessages[locale];
	const meta = [
		t.types[profile.userType as keyof typeof t.types],
		profile.localisation,
	].filter(Boolean);
	const facts = [
		{
			label: t.position,
			value: profile.position
				.map(
					(v) =>
						positionMessages[locale][v as keyof typeof positionMessages.fr],
				)
				.join(" · "),
		},
		{
			label: t.foot,
			value: profile.foot
				.map((v) => t.feet[v as keyof typeof t.feet])
				.join(" / "),
		},
	].filter((fact) => fact.value);
	return (
		<article className="space-y-5">
			<header className="flex items-center gap-5 pb-5 border-b border-hair">
				<img
					src={canonicalImage(profile.image) ?? "/logo.svg"}
					width="72"
					height="72"
					className="object-cover size-18 shrink-0 rounded-full border border-hair"
					alt={t.avatar}
				/>
				<div className="min-w-0">
					{meta.length > 0 && (
						<p className="font-label font-medium tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground">
							{meta.join(" · ")}
						</p>
					)}
					<h1
						className="mt-1 font-display font-normal leading-[0.95] uppercase text-[34px] break-words sm:text-[42px]"
						data-testid="profile-name"
					>
						{profile.name}
					</h1>
				</div>
			</header>
			<FollowControls id={profile.id} locale={locale} />
			{profile.biography && (
				<p className="whitespace-pre-wrap leading-relaxed text-[15px]">
					{profile.biography}
				</p>
			)}
			{facts.length > 0 && (
				<dl className="grid gap-x-8 gap-y-3 pt-4 border-t border-hair sm:grid-cols-2">
					{facts.map((fact) => (
						<div key={fact.label}>
							<dt className="font-label tracking-[0.16em] uppercase text-[11px] text-muted-foreground">
								{fact.label}
							</dt>
							<dd className="mt-0.5 text-[15px]">{fact.value}</dd>
						</div>
					))}
				</dl>
			)}
		</article>
	);
}
