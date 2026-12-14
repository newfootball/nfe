import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { clearIdentityCache } from "../src/lib/auth-cache";
import { AuthFailure } from "../src/lib/auth-context.server";
import {
	validateLogin,
	validateName,
	validateSignup,
} from "../src/lib/auth-input";
import {
	authReturnTo,
	isTrustedMutation,
	safeReturnPath,
	sessionCookiePolicy,
} from "../src/lib/auth-policy";
import { clientSource } from "../src/lib/client-source";
import {
	RateLimited,
	SIGNUP_PER_SOURCE,
	SignUpLimited,
	signInLimit,
	signUpLimit,
} from "../src/lib/oauth-state.server";

const refusal = async (run: () => Promise<unknown>) => {
	try {
		await run();
	} catch (error) {
		if (error instanceof AuthFailure) return error.reason;
		if (error instanceof SignUpLimited) return "limited";
		return "error";
	}
	return "accepted";
};

describe("auth boundary policy", () => {
	test("strict mutation origin also rejects sibling sites, missing origin and GET", () => {
		for (const origin of [
			"https://evil.test",
			"null",
			"https://app.test.evil",
			"",
		])
			expect(
				isTrustedMutation(
					new Request("https://app.test", {
						method: "POST",
						headers: { origin },
					}),
					"https://app.test",
				),
			).toBe(false);
		expect(
			isTrustedMutation(
				new Request("https://app.test", {
					method: "POST",
					headers: { origin: "https://app.test" },
				}),
				"https://app.test",
			),
		).toBe(true);
		expect(
			isTrustedMutation(
				new Request("https://app.test", {
					method: "POST",
					headers: {
						origin: "https://app.test",
						"sec-fetch-site": "same-site",
					},
				}),
				"https://app.test",
			),
		).toBe(false);
		expect(
			isTrustedMutation(
				new Request("https://app.test", {
					headers: { origin: "https://app.test" },
				}),
				"https://app.test",
			),
		).toBe(false);
	});
	test("secure host-only cookie; HTTP is an explicit loopback-only exception", () => {
		expect(sessionCookiePolicy("https://app.test", false)).toEqual({
			name: "__Host-nfe-session",
			options: { httpOnly: true, secure: true, sameSite: "lax", path: "/" },
		});
		expect(
			sessionCookiePolicy("http://127.0.0.1:3511", true).options.secure,
		).toBe(false);
		for (const origin of [
			"http://app.test",
			"http://127.0.0.1.evil.test",
			"https://app.test/path",
		])
			expect(() => sessionCookiePolicy(origin, true)).toThrow();
		expect(() => sessionCookiePolicy("http://localhost", false)).toThrow();
	});
	test("return paths fall back to the profile hub, never an external or /private target", () => {
		for (const path of [
			"https://evil.test",
			"//evil.test",
			"/\\evil.test",
			"/en/private",
			"/fr/private",
			"/fr/private?next=//evil.test",
			"/fr/%2f%2fevil.test",
			"/en/scouting",
			"/fr/scouting?next=//evil.test",
			"/fr/explore/../private",
			"/fr/explore?tab=comments",
			"/fr/explore?tab=likes&next=//evil.test",
			"/fr/user/",
			"/fr/user/../private",
			"/fr/user/.hidden",
			"/fr/user/a/b",
			`/fr/user/${"x".repeat(37)}`,
			"/fr/user/a?next=https://evil.test",
			"/fr/user/a%2f..",
			"https://evil.test/fr/user/a",
			null,
		])
			expect(safeReturnPath(path, "fr")).toBe("/fr/profile");
	});
	test("signed-in destinations are accepted as return paths", () => {
		for (const path of [
			"/fr/scouting",
			"/fr/explore",
			"/fr/explore?tab=likes",
			"/fr/explore?tab=favorites",
			"/fr/profile",
			"/fr/profile/follows",
			"/fr/user/abc123",
			"/fr/user/imported.user_1",
		])
			expect(safeReturnPath(path, "fr")).toBe(path);
		expect(safeReturnPath("/en/user/u-1", "en")).toBe("/en/user/u-1");
		expect(safeReturnPath("/fr", "fr")).toBe("/fr");
		expect(safeReturnPath("/en/publish", "en")).toBe("/en/publish");
		expect(safeReturnPath("/en", "fr")).toBe("/fr/profile");
		expect(safeReturnPath("/fr/sign-in", "fr")).toBe("/fr/profile");
	});
	test("every returnTo the app emits is honored after sign-in", async () => {
		const emitted: string[] = [];
		for await (const file of new Bun.Glob("src/**/*.{ts,tsx}").scan()) {
			const source = await Bun.file(file).text();
			for (const [, template = ""] of source.matchAll(
				/(?:returnTo:|postPath =|page =)\s*`([^`]+)`/g,
			))
				emitted.push(
					template
						.replaceAll(/\$\{(?:params\.)?locale\}/g, "fr")
						.replaceAll(/\$\{[^}]+\}/g, "abc123"),
				);
		}
		expect(emitted).toContain("/fr");
		expect(emitted).toContain("/fr/publish");
		expect(emitted.length).toBeGreaterThanOrEqual(18);
		for (const path of emitted) expect(safeReturnPath(path, "fr")).toBe(path);
	});
	test("an auth page never sends readers back to itself", () => {
		expect(authReturnTo("/fr/explore", {})).toBe("/fr/explore");
		expect(authReturnTo("/fr/sign-in", {})).toBe("");
		expect(authReturnTo("/fr/sign-in", { returnTo: "/fr/publish" })).toBe(
			"/fr/publish",
		);
		expect(authReturnTo("/en/sign-up", { returnTo: 3 })).toBe("");
	});
	test("identity change removes both private cache and pending prior-account writes", async () => {
		const query = new QueryClient();
		query.setQueryData(["private"], { id: "A" });
		let resolve: (value: string) => void = () => {};
		const pending = query
			.fetchQuery({
				queryKey: ["pending"],
				queryFn: () =>
					new Promise<string>((r) => {
						resolve = r;
					}),
			})
			.catch(() => {});
		await clearIdentityCache(query);
		resolve("A");
		await pending;
		expect(query.getQueryCache().getAll()).toEqual([]);
	});
});

test("runtime inputs reject malformed/extra fields without echoing secrets", () => {
	const credentials = {
		email: "synthetic@example.test",
		password: "Synthetic-Aa1!",
	};
	expect(validateLogin(credentials)).toEqual({
		valid: true,
		data: credentials,
	});
	expect(validateSignup({ ...credentials, name: " A " })).toEqual({
		valid: true,
		data: { ...credentials, name: "A" },
	});
	for (const input of [
		undefined,
		null,
		[],
		"invalid",
		1,
		{},
		{ name: null },
		{ name: 1 },
		{ name: " " },
		{ name: "A", userId: "victim" },
	])
		expect(validateName(input)).toEqual({ valid: false });
	for (const input of [
		undefined,
		null,
		{},
		{ ...credentials, name: "" },
		{ ...credentials, password: 1 },
		{ ...credentials, userId: "victim" },
	])
		expect(validateLogin(input)).toEqual({ valid: false });
	expect(validateSignup(credentials)).toEqual({ valid: false });
});

describe("password sign-in rate limit", () => {
	test("counts the site ceiling, then 5 / 15 min per normalized account", async () => {
		const seen: unknown[] = [];
		await signInLimit(" Player@Example.TEST ", async (...call) => {
			seen.push(call);
		});
		expect(seen).toEqual([
			["signin", "all", 100, 60],
			["signin-account", "player@example.test"],
		]);
	});
	test("a refused attempt reads as a wrong password, not as a known account", async () => {
		for (const refused of ["signin", "signin-account"]) {
			const charged: string[] = [];
			expect(
				await refusal(() =>
					signInLimit("a@example.test", async (action) => {
						charged.push(action);
						if (action === refused) throw new RateLimited();
					}),
				),
			).toBe("credentials");
			expect(charged.at(-1)).toBe(refused);
		}
	});
	test("an unreachable or missing Redis fails closed", async () => {
		expect(
			await refusal(() =>
				signInLimit("a@example.test", async () => {
					throw new Error("Shared authentication state unavailable");
				}),
			),
		).toBe("unavailable");
		const saved = process.env.START_OAUTH_REDIS_URL;
		delete process.env.START_OAUTH_REDIS_URL;
		try {
			expect(await refusal(() => signInLimit("a@example.test"))).toBe(
				"unavailable",
			);
		} finally {
			if (saved !== undefined) process.env.START_OAUTH_REDIS_URL = saved;
		}
	});
});

describe("password sign-up rate limit", () => {
	const request = (forwarded?: string) =>
		new Request("https://nfe.test/_serverFn", {
			headers: forwarded ? { "x-forwarded-for": forwarded } : {},
		});
	// Same fixed-window semantics as the Redis script, in memory.
	const windowed = () => {
		const counts = new Map<string, number>();
		return async (action: string, target: string, cap = 5) => {
			const key = `${action}|${target}`;
			const n = (counts.get(key) ?? 0) + 1;
			counts.set(key, n);
			if (n > cap) throw new RateLimited();
		};
	};
	test("is keyed by the proxy-appended client address, never a global key", async () => {
		const seen: unknown[] = [];
		await signUpLimit(
			clientSource(request("6.6.6.6, 203.0.113.7")),
			async (...call) => {
				seen.push(call);
			},
		);
		expect(seen).toEqual([
			[
				"signup-source",
				"203.0.113.7",
				SIGNUP_PER_SOURCE.cap,
				SIGNUP_PER_SOURCE.seconds,
			],
		]);
		expect(SIGNUP_PER_SOURCE.cap).toBeGreaterThan(10);
	});
	test("one address reaching its cap leaves other addresses open", async () => {
		const check = windowed();
		for (let i = 0; i < SIGNUP_PER_SOURCE.cap; i++)
			await signUpLimit("198.51.100.1", check);
		expect(await refusal(() => signUpLimit("198.51.100.1", check))).toBe(
			"limited",
		);
		expect(await refusal(() => signUpLimit("198.51.100.2", check))).toBe(
			"accepted",
		);
	});
	test("an unreachable or missing Redis fails closed", async () => {
		expect(
			await refusal(() =>
				signUpLimit("198.51.100.1", async () => {
					throw new Error("Shared authentication state unavailable");
				}),
			),
		).toBe("unavailable");
		const saved = process.env.START_OAUTH_REDIS_URL;
		delete process.env.START_OAUTH_REDIS_URL;
		try {
			expect(await refusal(() => signUpLimit("198.51.100.1"))).toBe(
				"unavailable",
			);
		} finally {
			if (saved !== undefined) process.env.START_OAUTH_REDIS_URL = saved;
		}
	});
	test("client address ignores spoofed prefixes and honours a direct deployment", () => {
		const saved = process.env.START_TRUST_PROXY;
		try {
			delete process.env.START_TRUST_PROXY;
			expect(clientSource(request("1.1.1.1,  203.0.113.9 "))).toBe(
				"203.0.113.9",
			);
			expect(clientSource(request())).toBe("unknown");
			process.env.START_TRUST_PROXY = "false";
			expect(clientSource(request("203.0.113.9"))).toBe("direct");
		} finally {
			if (saved === undefined) delete process.env.START_TRUST_PROXY;
			else process.env.START_TRUST_PROXY = saved;
		}
	});
});
