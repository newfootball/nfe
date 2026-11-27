export type EmptySurface = "feed" | "top" | "users" | "posts";
export type EmptyAction = "publish" | "explore" | "profile" | "join" | "clear";

// Every empty list offers a next step; guests are sent to sign-up instead of owner-only pages.
// `signedIn: null` means the viewer is still unknown, so no account-specific action is offered yet.
export function emptyActions({
	surface,
	signedIn,
	filtered = false,
}: {
	surface: EmptySurface;
	signedIn: boolean | null;
	filtered?: boolean;
}): EmptyAction[] {
	const own: EmptyAction[] =
		signedIn === null
			? []
			: [signedIn ? (surface === "users" ? "profile" : "publish") : "join"];
	if (surface === "feed") return [...own, "explore"];
	return filtered ? ["clear", ...own] : own;
}

// Personnes hides the viewer and profiles they follow, so the hint only applies to members.
export function emptyHint({
	surface,
	signedIn,
	filtered,
}: {
	surface: Exclude<EmptySurface, "feed">;
	signedIn: boolean | null;
	filtered: boolean;
}): "people" | "posts" | null {
	if (filtered) return null;
	if (surface === "users") return signedIn ? "people" : null;
	return surface === "posts" ? "posts" : null;
}
