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
	isTrustedMutation,
	safeReturnPath,
	sessionCookiePolicy,
} from "../src/lib/auth-policy";
import { RateLimited, signInLimit } from "../src/lib/oauth-state.server";

const refusal = async (run: () => Promise<unknown>) => {
	try {
		await run();
	} catch (error) {
		if (error instanceof AuthFailure) return error.reason;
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
			"/fr/profile",
			"/fr/profile/follows",
			"/fr/user/abc123",
			"/fr/user/imported.user_1",
		])
			expect(safeReturnPath(path, "fr")).toBe(path);
		expect(safeReturnPath("/en/user/u-1", "en")).toBe("/en/user/u-1");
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
