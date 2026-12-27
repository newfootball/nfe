import { Link } from "@tanstack/react-router";
import type { Locale } from "../../lib/messages";
import type { PublicProfile } from "../../lib/profile-contract";
import { profileRole } from "../../lib/profile-role";
import { Jersey } from "../home/jersey";
import { FollowToggle } from "./follow-toggle";

export function FollowRow({
	profile,
	locale,
	fallbackName,
}: {
	profile: PublicProfile;
	locale: Locale;
	fallbackName: string;
}) {
	const role = profileRole(profile, locale);
	return (
		<article className="relative flex items-center gap-3 px-4 py-3 transition-colors sm:rounded-sm sm:px-2 sm:-mx-2 hover:bg-muted/40">
			<Jersey
				number={profile.jerseyNumber}
				name={profile.name}
				image={profile.image}
				size={40}
			/>
			<span className="flex-1 min-w-0">
				<Link
					to="/$locale/user/$id"
					params={{ locale, id: profile.id }}
					className="block truncate font-semibold text-[14px] after:absolute after:inset-0 focus-visible:outline-none after:rounded-sm focus-visible:after:outline-2 focus-visible:after:outline-ring"
				>
					{profile.name ?? fallbackName}
				</Link>
				{role && (
					<small className="block truncate text-[12px] text-muted-foreground">
						{role}
					</small>
				)}
			</span>
			<FollowToggle
				id={profile.id}
				name={profile.name ?? fallbackName}
				locale={locale}
				className="relative z-10"
			/>
		</article>
	);
}
