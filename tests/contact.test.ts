import { expect, mock, test } from "bun:test";
import { createHmac } from "node:crypto";

mock.module("@tanstack/react-start/server-only", () => ({}));
const startServer = await import("@tanstack/react-start/server");
mock.module("@tanstack/react-start/server", () => ({
	...startServer,
	getRequest: () => new Request("https://nfe-foot.com"),
	setResponseHeader: () => {},
}));
const { contactInput, looksLikeSpam } = await import(
	"../src/lib/contact-input"
);
const { createWindowLimit, tokenStatus } = await import(
	"../src/lib/contact.server"
);

const secret = "app-password";
const token = (issuedAt: number) =>
	`${issuedAt}.${createHmac("sha256", `nfe-contact-form|${secret}`).update(String(issuedAt)).digest("base64url")}`;
const now = 1_800_000_000_000;

test("contact token requires a valid signature and a human fill time", () => {
	expect(tokenStatus(token(now - 10_000), secret, now)).toBe("valid");
	expect(tokenStatus(token(now - 1_000), secret, now)).toBe("early");
	expect(tokenStatus(token(now - 25 * 3_600_000), secret, now)).toBe("expired");
	expect(tokenStatus(token(now - 10_000), "other", now)).toBe("invalid");
	expect(tokenStatus(`${now - 10_000}.forged`, secret, now)).toBe("invalid");
	expect(tokenStatus("garbage", secret, now)).toBe("invalid");
});

test("contact input rejects header injection and unknown fields", () => {
	const valid = {
		name: "Jo Player",
		email: "jo@example.com",
		subject: "Question",
		message: "Bonjour, une question sur mon profil.",
		website: "",
		token: "t",
		challenge: "",
		locale: "fr",
	};
	expect(contactInput(valid).valid).toBe(true);
	expect(contactInput({ ...valid, subject: "Hi\r\nBcc: x@y.z" }).valid).toBe(
		false,
	);
	expect(contactInput({ ...valid, email: "nope" }).valid).toBe(false);
	expect(contactInput({ ...valid, extra: 1 }).valid).toBe(false);
	expect(contactInput({ ...valid, message: "short" }).valid).toBe(false);
});

test("link-stuffed messages are treated as spam", () => {
	expect(looksLikeSpam("see https://a.example")).toBe(false);
	expect(looksLikeSpam("http://a http://b www.c https://d")).toBe(true);
});

test("window limit caps each key until the window resets", () => {
	let clock = 0;
	const allow = createWindowLimit(2, 1_000, () => clock);
	expect([allow("ip"), allow("ip"), allow("ip"), allow("other")]).toEqual([
		true,
		true,
		false,
		true,
	]);
	clock = 1_000;
	expect(allow("ip")).toBe(true);
});

test("turnstile verification passes only on a Cloudflare success", async () => {
	const { verifyChallenge } = await import("../src/lib/contact.server");
	const calls: URLSearchParams[] = [];
	const reply = (success: boolean) =>
		(async (_url: unknown, init?: RequestInit) => {
			calls.push(init?.body as URLSearchParams);
			return Response.json({ success });
		}) as unknown as typeof fetch;
	expect(await verifyChallenge("t", "s", "1.2.3.4", reply(true))).toBe(true);
	expect(calls[0]?.get("remoteip")).toBe("1.2.3.4");
	expect(await verifyChallenge("t", "s", undefined, reply(false))).toBe(false);
	expect(await verifyChallenge("", "s", undefined, reply(true))).toBe(false);
	const broken = (async () => {
		throw new Error("down");
	}) as unknown as typeof fetch;
	expect(await verifyChallenge("t", "s", undefined, broken)).toBe(false);
});
