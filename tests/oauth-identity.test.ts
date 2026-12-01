import { expect, test } from "bun:test";
import {
	IdentityRefusal,
	importPlan,
	linkDecision,
	provisionerIsolated,
	resolveCallback,
	signupEmail,
	singleIdentity,
	unlinkDecision,
} from "../src/lib/oauth-identity-policy";
import { googleStartResponse } from "../src/lib/oauth-start-handler";

const refusal = (run: () => unknown) => {
	try {
		run();
	} catch (error) {
		if (error instanceof IdentityRefusal) return error.reason;
		throw error;
	}
	return "accepted";
};
const mapped = { userId: "user-a", subject: "sub-a" };

test("sign-in resolves a mapped subject, creates only for an unknown one without a session", () => {
	expect(
		resolveCallback({ intent: "signin", currentId: null, found: mapped }),
	).toEqual({ action: "session", userId: "user-a" });
	expect(
		resolveCallback({ intent: "signin", currentId: "user-a", found: mapped }),
	).toEqual({ action: "session", userId: "user-a" });
	expect(
		resolveCallback({ intent: "signin", currentId: null, found: null }),
	).toEqual({ action: "signup" });
	expect(
		refusal(() =>
			resolveCallback({ intent: "signin", currentId: "user-a", found: null }),
		),
	).toBe("unknown");
	expect(
		refusal(() =>
			resolveCallback({ intent: "signin", currentId: "user-b", found: mapped }),
		),
	).toBe("mismatch");
});

test("sign-up creates only for an unknown subject without a session", () => {
	expect(
		resolveCallback({ intent: "signup", currentId: null, found: null }),
	).toEqual({ action: "signup" });
	expect(
		resolveCallback({ intent: "signup", currentId: null, found: mapped }),
	).toEqual({ action: "session", userId: "user-a" });
	expect(
		refusal(() =>
			resolveCallback({ intent: "signup", currentId: "user-b", found: null }),
		),
	).toBe("session");
	expect(
		refusal(() =>
			resolveCallback({ intent: "signup", currentId: "user-b", found: mapped }),
		),
	).toBe("mismatch");
});

test("link needs the bound session and never moves a subject between accounts", () => {
	expect(
		resolveCallback({ intent: "link", currentId: "user-b", found: null }),
	).toEqual({ action: "link", userId: "user-b" });
	expect(
		resolveCallback({ intent: "link", currentId: "user-a", found: mapped }),
	).toEqual({ action: "linked", userId: "user-a" });
	expect(
		refusal(() =>
			resolveCallback({ intent: "link", currentId: null, found: null }),
		),
	).toBe("session");
	expect(
		refusal(() =>
			resolveCallback({ intent: "link", currentId: null, found: mapped }),
		),
	).toBe("session");
	expect(
		refusal(() =>
			resolveCallback({ intent: "link", currentId: "user-b", found: mapped }),
		),
	).toBe("taken");
});

test("an unrecognised intent is refused instead of defaulting to creation", () => {
	for (const intent of ["", "SIGNUP", "create", undefined])
		expect(
			refusal(() =>
				resolveCallback({
					intent: intent as "signin",
					currentId: null,
					found: null,
				}),
			),
		).toBe("unknown");
});

test("an account keeps a single Google identity", () => {
	expect(linkDecision(null, "sub-b")).toBe("attach");
	expect(linkDecision(mapped, "sub-a")).toBe("noop");
	expect(refusal(() => linkDecision(mapped, "sub-b"))).toBe("occupied");
	expect(refusal(() => linkDecision(null, "bad subject"))).toBe("unknown");
	expect(refusal(() => linkDecision(null, ""))).toBe("unknown");
	expect(refusal(() => linkDecision(null, "x".repeat(256)))).toBe("unknown");
});

test("sign-up accepts only an email Google marks verified", () => {
	expect(signupEmail({ email: "new@example.test", emailVerified: true })).toBe(
		"new@example.test",
	);
	for (const claims of [
		{ email: "new@example.test", emailVerified: false },
		{ email: "new@example.test", emailVerified: "true" },
		{ email: "new@example.test" },
		{ emailVerified: true },
		{ email: "", emailVerified: true },
		{ email: "no-at-sign", emailVerified: true },
		{ email: "two words@example.test", emailVerified: true },
		{ email: `${"a".repeat(250)}@example.test`, emailVerified: true },
		{ email: 42, emailVerified: true },
	])
		expect(refusal(() => signupEmail(claims))).toBe("unverified");
});

test("unlink is refused while Google is the only way to sign in", () => {
	expect(unlinkDecision({ linked: true, hasPassword: true })).toBe("remove");
	expect(unlinkDecision({ linked: false, hasPassword: true })).toBe("noop");
	expect(unlinkDecision({ linked: false, hasPassword: false })).toBe("noop");
	expect(
		refusal(() => unlinkDecision({ linked: true, hasPassword: false })),
	).toBe("password");
});

const row = (userId: string, subject: string, extra: object = {}) => ({
	$id: userId,
	issuer: "https://accounts.google.com",
	provider: "google",
	subject,
	userId,
	...extra,
});
test("stored identities are accepted only when unambiguous and well formed", () => {
	expect(singleIdentity([], { subject: "sub-a" })).toBeNull();
	expect(
		singleIdentity([row("user-a", "sub-a")], { subject: "sub-a" }),
	).toEqual(mapped);
	expect(
		singleIdentity([row("user-a", "sub-a")], { userId: "user-a" }),
	).toEqual(mapped);
	for (const rows of [
		[row("user-a", "sub-a"), row("user-b", "sub-a")],
		[row("user-a", "sub-other")],
		[row("user-a", "sub-a", { $id: "user-b" })],
		[row("user-a", "sub-a", { issuer: "https://evil.example" })],
		[row("user-a", "sub-a", { provider: "other" })],
		[row("", "sub-a")],
		[null],
	])
		expect(() => singleIdentity(rows, { subject: "sub-a" })).toThrow(
			"Identity unavailable",
		);
	expect(() =>
		singleIdentity([row("user-b", "sub-b")], { userId: "user-a" }),
	).toThrow("Identity unavailable");
});

test("the provisioner key is refused when missing or shared", () => {
	const env = {
		START_OAUTH_PROVISIONER_KEY: "provisioner",
		START_OAUTH_BROKER_KEY: "broker",
		START_APPWRITE_SESSION_KEY: "session",
		START_APPWRITE_PROFILE_WRITER_KEY: "writer",
		START_APPWRITE_PROJECT: "provisioner",
	};
	expect(provisionerIsolated(env)).toBe(true);
	expect(provisionerIsolated({ ...env, START_OAUTH_PROVISIONER_KEY: "" })).toBe(
		false,
	);
	expect(
		provisionerIsolated({ ...env, START_OAUTH_PROVISIONER_KEY: undefined }),
	).toBe(false);
	for (const shared of [
		"START_OAUTH_BROKER_KEY",
		"START_APPWRITE_SESSION_KEY",
		"START_APPWRITE_PROFILE_WRITER_KEY",
	])
		expect(provisionerIsolated({ ...env, [shared]: "provisioner" })).toBe(
			false,
		);
});

test("registry import creates missing identities and stops on any conflict", () => {
	const wanted = [
		{ userId: "user-a", subject: "sub-a" },
		{ userId: "user-b", subject: "sub-b" },
		{ userId: "user-c", subject: "sub-c" },
	];
	expect(importPlan(wanted, [])).toEqual({
		create: wanted,
		present: 0,
		conflicts: 0,
	});
	expect(importPlan(wanted, [wanted[0], wanted[2]] as typeof wanted)).toEqual({
		create: [wanted[1]] as typeof wanted,
		present: 2,
		conflicts: 0,
	});
	expect(importPlan(wanted, wanted)).toEqual({
		create: [],
		present: 3,
		conflicts: 0,
	});
	// Subject already owned by another account, and account holding another subject.
	expect(
		importPlan(wanted, [
			{ userId: "user-z", subject: "sub-a" },
			{ userId: "user-b", subject: "sub-other" },
		]),
	).toEqual({ create: [wanted[2]] as typeof wanted, present: 0, conflicts: 2 });
	expect(() =>
		importPlan(
			[
				{ userId: "user-a", subject: "sub-a" },
				{ userId: "user-b", subject: "sub-a" },
			],
			[],
		),
	).toThrow("Ambiguous registry");
});

const startRequest = (values: [string, string][]) => {
	const body = new URLSearchParams();
	for (const [key, value] of values) body.append(key, value);
	return new Request("https://example.test/oauth/google", {
		method: "POST",
		body,
	});
};
test("the start form carries sign-up and link only as explicit intents", async () => {
	for (const [values, expected] of [
		[[["locale", "en"]], "signin"],
		[
			[
				["locale", "en"],
				["intent", "signup"],
			],
			"signup",
		],
		[
			[
				["locale", "en"],
				["intent", "link"],
				["password", "synthetic-password"],
			],
			"link:synthetic-password",
		],
	] as [[string, string][], string][]) {
		const seen: string[] = [];
		const response = await googleStartResponse(
			startRequest(values),
			() => {},
			async (locale, intent, password) => {
				seen.push(
					[locale, intent, ...(password === undefined ? [] : [password])].join(
						":",
					),
				);
				return "https://accounts.google.com/synthetic";
			},
		);
		expect(seen).toEqual([`en:${expected}`]);
		expect(response.headers.get("location")).toBe(
			"https://accounts.google.com/synthetic",
		);
	}
});
test("an unknown or repeated intent never starts a flow", async () => {
	for (const intent of [["signin"], ["create"], [""], ["signup", "link"]]) {
		let started = false;
		const response = await googleStartResponse(
			startRequest([
				["locale", "en"],
				...intent.map((value): [string, string] => ["intent", value]),
			]),
			() => {},
			async () => {
				started = true;
				return "https://accounts.google.com/synthetic";
			},
		);
		expect(started).toBe(false);
		// A malformed form is rejected before its locale is trusted.
		expect(response.headers.get("location")).toBe(
			intent.length > 1
				? "/fr/sign-in?oauth=failed"
				: "/en/sign-in?oauth=failed",
		);
	}
});
test("a link never starts without exactly one password, and nothing else takes one", async () => {
	const link: [string, string][] = [
		["locale", "en"],
		["intent", "link"],
	];
	const security = "/en/profile/account-security?google=failed";
	for (const [values, expected] of [
		[link, security],
		[[...link, ["password", ""]], security],
		[[...link, ["password", "x".repeat(257)]], security],
		// A malformed form is rejected before its locale or intent is trusted.
		[
			[...link, ["password", "one"], ["password", "two"]],
			"/fr/sign-in?oauth=failed",
		],
		[
			[
				["locale", "en"],
				["password", "synthetic-password"],
			],
			"/en/sign-in?oauth=failed",
		],
		[
			[
				["locale", "en"],
				["intent", "signup"],
				["password", "synthetic-password"],
			],
			"/en/sign-in?oauth=failed",
		],
	] as [[string, string][], string][]) {
		let started = false;
		const response = await googleStartResponse(
			startRequest(values),
			() => {},
			async () => {
				started = true;
				return "https://accounts.google.com/synthetic";
			},
		);
		expect(started).toBe(false);
		expect(response.headers.get("location")).toBe(expected);
		expect(await response.text()).toBe("");
	}
});
test("a refused start returns to the page that asked for it", async () => {
	const refuse = async () => {
		throw new Error("Unavailable broker");
	};
	const location = async (values: [string, string][]) =>
		(
			await googleStartResponse(startRequest(values), () => {}, refuse)
		).headers.get("location");
	expect(
		await location([
			["locale", "fr"],
			["intent", "link"],
			["password", "synthetic-password"],
		]),
	).toBe("/fr/profile/account-security?google=failed");
	expect(
		await location([
			["locale", "fr"],
			["intent", "signup"],
		]),
	).toBe("/fr/sign-in?oauth=failed");
	const forbidden = await googleStartResponse(
		startRequest([
			["locale", "en"],
			["intent", "link"],
		]),
		() => {
			throw new Error("Cross-origin");
		},
		refuse,
	);
	expect(forbidden.headers.get("location")).toBe("/fr/sign-in?oauth=failed");
});
