/** Scouting lists only players who said yes, so an onboarded player who never answered is asked. */
export function needsOpenPrompt(
	profile: Record<string, unknown> | null,
	answer: unknown,
) {
	return (
		profile?.userType === "PLAYER" &&
		profile.isOnboarded === true &&
		typeof answer !== "boolean"
	);
}
/** An unticked box is not a "no" from someone who never answered. */
export const openFromForm = (ticked: boolean, answer: boolean | null) =>
	ticked || answer !== null ? ticked : undefined;
