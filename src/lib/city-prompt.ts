/** The owner is asked to pick their city while it has no geolocated place: searches and city filters skip them. */
export function needsCityPrompt(own: {
	profile: unknown | null;
	place: unknown | null;
}) {
	return !!own.profile && !own.place;
}
