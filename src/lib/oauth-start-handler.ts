// The route supplies the request-context origin guard and server-only broker.
type StartIntent = "signin" | "signup" | "link";
const fields = ["locale", "intent", "password"];
export async function googleStartResponse(
	request: Request,
	authorize: () => unknown,
	begin: (
		locale: "fr" | "en",
		intent: StartIntent,
		password?: string,
	) => Promise<string>,
) {
	let locale: "fr" | "en" = "fr";
	let intent: StartIntent = "signin";
	try {
		authorize();
		const form = await request.formData();
		if (
			[...form.keys()].some((key) => !fields.includes(key)) ||
			form.getAll("locale").length !== 1 ||
			form.getAll("intent").length > 1 ||
			form.getAll("password").length > 1
		)
			throw new Error("Invalid input");
		const candidate = form.get("locale");
		if (candidate !== "fr" && candidate !== "en")
			throw new Error("Invalid locale");
		locale = candidate;
		// Absent means sign-in. Creation and linking are never the default.
		const wanted = form.get("intent");
		if (wanted !== null && wanted !== "signup" && wanted !== "link")
			throw new Error("Invalid intent");
		intent = wanted ?? "signin";
		// A link is confirmed with the account password, entered just now. It is
		// passed on once, never echoed, stored or logged; no other intent takes one.
		const password = form.get("password");
		if (intent === "link") {
			if (
				typeof password !== "string" ||
				password.length < 1 ||
				password.length > 256
			)
				throw new Error("Invalid input");
			return redirect(await begin(locale, intent, password));
		}
		if (password !== null) throw new Error("Invalid input");
		return redirect(await begin(locale, intent));
	} catch {
		return redirect(
			intent === "link"
				? `/${locale}/profile/account-security?google=failed`
				: `/${locale}/sign-in?oauth=failed`,
		);
	}
}
function redirect(location: string) {
	return new Response(null, {
		status: 303,
		headers: {
			Location: location,
			"Cache-Control": "private, no-store",
			"Referrer-Policy": "no-referrer",
		},
	});
}
