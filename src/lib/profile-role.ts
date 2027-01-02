import type { Locale } from "./messages";
import type { PublicProfile } from "./profile-contract";
import { positionMessages, profileMessages } from "./profile-messages";
import { ageOf } from "./profile-visibility";

export function profileRole(
	profile: Pick<
		PublicProfile,
		"position" | "userType" | "club" | "localisation"
	>,
	locale: Locale,
) {
	const positions = positionMessages[locale] as Record<string, string>,
		types = profileMessages[locale].types as Record<string, string>,
		first = profile.position[0];
	return [
		(first && positions[first]) || types[profile.userType] || null,
		profile.club ?? profile.localisation,
	]
		.filter(Boolean)
		.join(" · ");
}

export function peerSummary(
	profile: Pick<PublicProfile, "userType" | "localisation" | "birthYear">,
	locale: Locale,
) {
	const t = profileMessages[locale],
		types = t.types as Record<string, string>;
	return [
		types[profile.userType],
		profile.localisation,
		profile.birthYear === null
			? null
			: t.bornIn(profile.birthYear, ageOf(profile.birthYear)),
	]
		.filter(Boolean)
		.join(" · ");
}
