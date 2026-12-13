const SLUG = "[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}";

export function safeReturnPath(value: unknown, locale: "fr" | "en") {
	const allowed = [
		"",
		"/publish",
		"/post/my",
		"/messages",
		"/notifications",
		"/onboarding",
		"/scouting",
		"/explore",
		"/explore?tab=likes",
		"/explore?tab=favorites",
		"/profile",
		"/profile/favorites",
		"/profile/follows",
		"/profile/edit-user",
		"/profile/account-security",
		"/profile/my-data",
	].map((path) => `/${locale}${path}`);
	const dynamic = [
		`post/${SLUG}(?:/edit)?`,
		`messages/${SLUG}`,
		`user/${SLUG}`,
	].map((path) => new RegExp(`^/${locale}/${path}$`));
	return typeof value === "string" &&
		(allowed.includes(value) || dynamic.some((pattern) => pattern.test(value)))
		? value
		: `/${locale}/profile`;
}

const AUTH_PAGE = /^\/(?:fr|en)\/sign-(?:in|up)$/;

/** The return path an auth link carries: an auth page passes its own along. */
export function authReturnTo(pathname: string, search: unknown) {
	if (!AUTH_PAGE.test(pathname)) return pathname;
	const current = (search as { returnTo?: unknown } | undefined)?.returnTo;
	return typeof current === "string" ? current : "";
}

export function isTrustedMutation(request: Request, origin: string) {
	return (
		request.method === "POST" &&
		request.headers.get("origin") === origin &&
		!["cross-site", "same-site"].includes(
			request.headers.get("sec-fetch-site") ?? "",
		)
	);
}

export function sessionCookiePolicy(origin: string, allowLoopback: boolean) {
	const url = new URL(origin);
	const secure = url.protocol === "https:";
	if (
		!secure &&
		!(
			allowLoopback &&
			url.protocol === "http:" &&
			["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
		)
	) {
		throw new Error("HTTPS required");
	}
	if (url.origin !== origin || url.username || url.password)
		throw new Error("Invalid origin");
	return {
		name: secure ? "__Host-nfe-session" : "nfe-session-dev",
		options: { httpOnly: true, secure, sameSite: "lax" as const, path: "/" },
	};
}
