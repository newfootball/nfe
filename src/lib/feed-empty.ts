export type EmptySurface = "feed" | "top" | "users" | "posts";
export type EmptyAction = "publish" | "explore" | "profile" | "join" | "clear";

// Every empty list offers a next step; guests are sent to sign-up instead of owner-only pages.
export function emptyActions({
	surface,
	signedIn,
	filtered = false,
}: {
	surface: EmptySurface;
	signedIn: boolean;
	filtered?: boolean;
}): EmptyAction[] {
	const own: EmptyAction = signedIn
		? surface === "users"
			? "profile"
			: "publish"
		: "join";
	if (surface === "feed") return [own, "explore"];
	return filtered ? ["clear", own] : [own];
}
