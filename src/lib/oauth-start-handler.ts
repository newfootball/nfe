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
	let stage: "origin" | "input" | "begin" = "origin";
	try {
		authorize();
		stage = "input";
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
			stage = "begin";
			return redirect(await begin(locale, intent, password));
		}
		if (password !== null) throw new Error("Invalid input");
		stage = "begin";
		return redirect(await begin(locale, intent));
	} catch (error) {
		console.error(
			JSON.stringify({
				oauth: { event: "start_failed", intent, stage, ...cause(error) },
			}),
		);
		return redirect(
			intent === "link"
				? `/${locale}/profile/account-security?google=failed`
				: `/${locale}/sign-in?oauth=failed`,
		);
	}
}
// Only fixed labels leave the process: never a message that could carry input.
function cause(error: unknown) {
	if (!(error instanceof Error)) return { reason: "unknown" };
	const { reason, type, code } = error as Error & Record<string, unknown>;
	const label = (value: unknown) =>
		typeof value === "string" && /^[A-Za-z_ ]{1,64}$/.test(value)
			? value
			: undefined;
	return {
		reason: label(reason) ?? label(type) ?? label(error.message) ?? error.name,
		...(typeof code === "number" ? { code } : {}),
	};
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
