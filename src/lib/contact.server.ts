import "@tanstack/react-start/server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import nodemailer from "nodemailer";
import { isTrustedMutation } from "./auth-policy";
import {
	type ContactInput,
	type ContactResult,
	looksLikeSpam,
} from "./contact-input";

const minFillMs = 3_000;
const maxTokenAgeMs = 24 * 3_600_000;

function mailConfig() {
	const user = process.env.START_CONTACT_SMTP_USER;
	const password = process.env.START_CONTACT_SMTP_PASSWORD;
	if (!user || !password) return undefined;
	return {
		host: process.env.START_CONTACT_SMTP_HOST || "smtp.gmail.com",
		port: Number(process.env.START_CONTACT_SMTP_PORT || 465),
		user,
		password,
		to: process.env.START_CONTACT_TO || user,
	};
}

const sign = (secret: string, issuedAt: string) =>
	createHmac("sha256", `nfe-contact-form|${secret}`)
		.update(issuedAt)
		.digest("base64url");

function turnstileConfig() {
	const siteKey = process.env.START_TURNSTILE_SITE_KEY;
	const secret = process.env.START_TURNSTILE_SECRET_KEY;
	return siteKey && secret ? { siteKey, secret } : undefined;
}

export function issueContactToken() {
	setResponseHeader("Cache-Control", "private, no-store");
	const config = mailConfig();
	if (!config)
		return { available: false as const, token: "", challengeSiteKey: "" };
	const issuedAt = String(Date.now());
	return {
		available: true as const,
		token: `${issuedAt}.${sign(config.password, issuedAt)}`,
		challengeSiteKey: turnstileConfig()?.siteKey ?? "",
	};
}

export async function verifyChallenge(
	response: string,
	secret: string,
	remoteip: string | undefined,
	post: typeof fetch = fetch,
) {
	if (!response) return false;
	const body = new URLSearchParams({ secret, response });
	if (remoteip) body.set("remoteip", remoteip);
	try {
		const reply = await post(
			"https://challenges.cloudflare.com/turnstile/v0/siteverify",
			{ method: "POST", body, signal: AbortSignal.timeout(5_000) },
		);
		const outcome = (await reply.json()) as { success?: unknown };
		return outcome.success === true;
	} catch {
		return false;
	}
}

export function tokenStatus(
	token: string,
	secret: string,
	now = Date.now(),
): "valid" | "early" | "expired" | "invalid" {
	const [issuedAt, signature] = token.split(".");
	if (!issuedAt || !signature || !/^\d{13}$/.test(issuedAt)) return "invalid";
	const expected = Buffer.from(sign(secret, issuedAt));
	const received = Buffer.from(signature);
	if (
		expected.length !== received.length ||
		!timingSafeEqual(expected, received)
	)
		return "invalid";
	const age = now - Number(issuedAt);
	if (age < minFillMs) return "early";
	if (age > maxTokenAgeMs) return "expired";
	return "valid";
}

export function createWindowLimit(
	limit: number,
	windowMs: number,
	now: () => number = Date.now,
	maxKeys = 10_000,
) {
	let start = now();
	let counts = new Map<string, number>();
	return (key: string) => {
		if (now() - start >= windowMs || counts.size >= maxKeys) {
			start = now();
			counts = new Map();
		}
		const count = (counts.get(key) ?? 0) + 1;
		counts.set(key, count);
		return count <= limit;
	};
}

const perSource = createWindowLimit(3, 10 * 60_000);
const sitewide = createWindowLimit(30, 60 * 60_000);

// Traefik appends the peer address last; earlier values are client-supplied.
function clientSource(request: Request) {
	if (process.env.START_TRUST_PROXY === "false") return "direct";
	return (
		request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
		"unknown"
	);
}

export async function sendContactMessage(
	input: { valid: true; data: ContactInput } | { valid: false },
): Promise<ContactResult> {
	setResponseHeader("Cache-Control", "private, no-store");
	const request = getRequest();
	const origin = process.env.START_APP_ORIGIN || new URL(request.url).origin;
	if (!isTrustedMutation(request, origin))
		return { ok: false, error: "invalid" };
	const config = mailConfig();
	if (!config) return { ok: false, error: "unavailable" };
	if (!input.valid) return { ok: false, error: "invalid" };
	const data = input.data;
	// Bots that fill the hidden field or submit instantly get a silent success.
	const status = tokenStatus(data.token, config.password);
	if (status === "invalid" || status === "expired")
		return { ok: false, error: "expired" };
	if (data.website || status === "early" || looksLikeSpam(data.message))
		return { ok: true };
	const source = clientSource(request);
	const turnstile = turnstileConfig();
	if (
		turnstile &&
		!(await verifyChallenge(
			data.challenge,
			turnstile.secret,
			["direct", "unknown"].includes(source) ? undefined : source,
		))
	)
		return { ok: false, error: "challenge" };
	if (!perSource(source) || !sitewide("all"))
		return { ok: false, error: "rate" };
	try {
		await nodemailer
			.createTransport({
				host: config.host,
				port: config.port,
				secure: config.port === 465,
				auth: { user: config.user, pass: config.password },
				connectionTimeout: 10_000,
				greetingTimeout: 10_000,
				socketTimeout: 15_000,
			})
			.sendMail({
				from: { name: "NFE Contact", address: config.user },
				to: config.to,
				replyTo: { name: data.name, address: data.email },
				subject: `[NFE contact] ${data.subject}`,
				text: [
					`Nom : ${data.name}`,
					`Email : ${data.email}`,
					`Langue : ${data.locale}`,
					"",
					data.message,
				].join("\n"),
			});
		return { ok: true };
	} catch {
		console.error(JSON.stringify({ event: "contact.send_failed" }));
		return { ok: false, error: "unavailable" };
	}
}
