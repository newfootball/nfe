import { describe, expect, test } from "bun:test";
import {
	INTENT_TTL,
	rememberIntent,
	rememberReturn,
	resumePath,
	takeIntent,
} from "../src/lib/auth-intent";

const memory = () => {
	const data = new Map<string, string>();
	return {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
		removeItem: (key: string) => void data.delete(key),
		data,
	};
};
const like = { returnTo: "/fr", action: "like" as const, target: "post-1" };

describe("auth intent", () => {
	test("a guest action resumes once, for its own target only", () => {
		const s = memory();
		rememberIntent("fr", like, s, 0);
		expect(takeIntent("fr", "like", "post-2", s, 1)).toBe(false);
		expect(takeIntent("fr", "favorite", "post-1", s, 1)).toBe(false);
		expect(takeIntent("fr", "like", "post-1", s, 1)).toBe(true);
		expect(takeIntent("fr", "like", "post-1", s, 2)).toBe(false);
	});

	test("an expired or tampered intent is dropped", () => {
		const s = memory();
		rememberIntent("fr", like, s, 0);
		expect(takeIntent("fr", "like", "post-1", s, INTENT_TTL)).toBe(false);
		expect(s.data.size).toBe(0);
		s.setItem(
			"nfe-auth-intent",
			JSON.stringify({ ...like, returnTo: "https://evil.test", at: 0 }),
		);
		expect(takeIntent("fr", "like", "post-1", s, 1)).toBe(false);
		s.setItem(
			"nfe-auth-intent",
			JSON.stringify({ ...like, action: "delete", at: 0 }),
		);
		expect(takeIntent("fr", "like", "post-1", s, 1)).toBe(false);
		s.setItem("nfe-auth-intent", "{");
		expect(resumePath("fr", "/fr/profile", s, 1)).toBeNull();
	});

	test("only allowed return paths are remembered", () => {
		const s = memory();
		rememberIntent("fr", { ...like, returnTo: "//evil.test" }, s, 0);
		expect(s.data.size).toBe(0);
		rememberReturn("fr", "/en/messages", undefined, s, 0);
		expect(s.data.size).toBe(0);
	});

	test("Google sign-in lands on the profile, then returns once", () => {
		const s = memory();
		rememberIntent("fr", { ...like, returnTo: "/fr/post/post-1" }, s, 0);
		expect(resumePath("fr", "/fr/sign-in", s, 1)).toBeNull();
		expect(resumePath("fr", "/fr/onboarding", s, 1)).toBeNull();
		expect(resumePath("fr", "/fr/profile", s, 1)).toBe("/fr/post/post-1");
		expect(resumePath("fr", "/fr/explore", s, 2)).toBeNull();
		expect(takeIntent("fr", "like", "post-1", s, 3)).toBe(true);
	});

	test("a plain return is used once and an email sign-in lands in place", () => {
		const s = memory();
		rememberReturn("fr", "/fr/messages", undefined, s, 0);
		expect(resumePath("fr", "/fr/profile", s, 1)).toBe("/fr/messages");
		expect(resumePath("fr", "/fr/profile", s, 2)).toBeNull();
		rememberIntent("fr", like, s, 0);
		expect(resumePath("fr", "/fr", s, 1)).toBeNull();
		expect(resumePath("fr", "/fr/profile", s, 2)).toBeNull();
	});

	test("only the sign-in opened for the action keeps it", () => {
		const s = memory();
		rememberIntent("fr", like, s, 0);
		rememberReturn("fr", "/fr", "like", s, 1);
		expect(takeIntent("fr", "like", "post-1", s, 2)).toBe(true);
		rememberIntent("fr", like, s, 0);
		rememberReturn("fr", "/fr", undefined, s, 1);
		expect(takeIntent("fr", "like", "post-1", s, 2)).toBe(false);
		expect(resumePath("fr", "/fr/profile", s, 2)).toBe("/fr");
		rememberIntent("fr", like, s, 0);
		rememberReturn("fr", "/fr/explore", "like", s, 1);
		expect(takeIntent("fr", "like", "post-1", s, 2)).toBe(false);
		rememberIntent("fr", like, s, 0);
		rememberReturn("fr", "", undefined, s, 1);
		expect(s.data.size).toBe(0);
	});
});
