import type { Locale } from "./messages";
import type { PublicProfile } from "./profile-contract";
import { positionMessages, profileMessages } from "./profile-messages";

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
