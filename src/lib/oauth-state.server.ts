import "@tanstack/react-start/server-only";
import { createHash, randomBytes } from "node:crypto";
import { createClient } from "redis";
import { AuthFailure, configuration } from "./auth-context.server";

export const randomSecret = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
	createHash("sha256").update(value).digest("hex");
const redisConnection = (url: string) =>
	createClient({
		url,
		socket: { connectTimeout: 3000, reconnectStrategy: false },
		disableOfflineQueue: true,
	});
async function shared<T>(
	run: (
		client: ReturnType<typeof redisConnection>,
		prefix: string,
	) => Promise<T>,
) {
	const config = configuration();
	const url = process.env.START_OAUTH_REDIS_URL;
	if (!url) throw new Error("Shared authentication state unavailable");
	const parsed = new URL(url);
	if (
		parsed.protocol !== "rediss:" &&
		!(
			process.env.START_AUTH_ALLOW_HTTP_LOOPBACK === "true" &&
			parsed.protocol === "redis:" &&
			["localhost", "127.0.0.1"].includes(parsed.hostname)
		)
	)
		throw new Error("Protected Redis required");
	const client = redisConnection(url);
	client.on("error", () => {}); // Never log connection credentials or challenge payloads.
	try {
		await client.connect();
		return await run(
			client,
			`nfe:auth52:${digest(`${config.origin}|${config.project}`)}:`,
		);
	} finally {
		if (client.isOpen) client.destroy();
	}
}
export async function saveState(
	kind: string,
	handle: string,
	value: unknown,
	ttl: number,
) {
	return shared(async (client, prefix) => {
		const saved = await client.set(
			`${prefix}${kind}:${digest(handle)}`,
			JSON.stringify(value),
			{ EX: ttl, NX: true },
		);
		if (!saved) throw new Error("State collision");
	});
}
export async function consumeState(
	kind: string,
	handle: string,
): Promise<unknown> {
	return shared(async (client, prefix) => {
		const result = await client.getDel(`${prefix}${kind}:${digest(handle)}`);
		return result ? JSON.parse(result) : null;
	});
}
export class RateLimited extends Error {
	constructor() {
		super("Request unavailable");
	}
}
// Fixed shared windows, no API-key bypass and no untrusted forwarded-IP identity.
// Global caps deliberately fail closed for all instances, including unknown targets.
export async function limit(
	action: string,
	target: string,
	cap = 5,
	seconds = 900,
) {
	return shared(async (client, prefix) => {
		const result = await client.eval(
			"local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
			{
				keys: [`${prefix}limit:${action}:${digest(target)}`],
				arguments: [String(seconds)],
			},
		);
		if (Number(result) > cap) throw new RateLimited();
	});
}
/**
 * Site-wide ceiling of one flow, keyed apart from every other flow and from
 * per-target windows: a flood of one flow (recovery, verification, password
 * change, challenge capture or finish, Google start) cannot close another.
 * Each ceiling still fails closed for every instance once reached.
 */
export const FLOW_CEILINGS = {
	recovery: 100,
	verify: 100,
	"password-change": 100,
	"oauth-unlink": 100,
	"challenge-capture:reset": 100,
	"challenge-capture:verify": 100,
	"challenge-finish:reset": 100,
	"challenge-finish:verify": 100,
	"oauth-start": 40,
} as const;
export type Flow = keyof typeof FLOW_CEILINGS;
export async function flowLimit(flow: Flow, check: typeof limit = limit) {
	await check(`flow:${flow}`, "all", FLOW_CEILINGS[flow], 60);
}
/** Flow ceiling first, then the per-target window of that same flow. */
export async function requestLimit(
	flow: Exclude<Flow, "oauth-start" | `challenge-${string}`>,
	target: string,
	check: typeof limit = limit,
) {
	await flowLimit(flow, check);
	await check(flow, target);
}
/**
 * The Google start is public: it gets its own site-wide ceiling instead of the
 * 5 / 15 min per-target window, so a handful of forged starts cannot close
 * Google for everyone, and a flood of starts never reaches another flow.
 */
export async function startLimit(check: typeof limit = limit) {
	await flowLimit("oauth-start", check);
}
/**
 * Password sign-in and sign-up run through a client carrying an API key, which
 * Appwrite does not rate-limit, so the app caps them itself: a site-wide ceiling
 * of its own (a flood cannot close recovery or Google) and the 5 / 15 min
 * per-account window of the Google link password check. A refused attempt reads
 * as a wrong password; a missing or unreachable Redis fails closed.
 */
export async function signInLimit(email: string, check: typeof limit = limit) {
	try {
		await check("signin", "all", 100, 60);
		await check("signin-account", email.trim().toLowerCase());
	} catch (error) {
		throw new AuthFailure(
			error instanceof RateLimited ? "credentials" : "unavailable",
		);
	}
}
/**
 * Password sign-up creates the account through the sessions.write key, which
 * Appwrite does not rate-limit: without it every visitor would share the
 * 10 accounts / hour / IP abuse budget of the app server. The app caps sign-up
 * per client address instead (the proxy-appended X-Forwarded-For value), so a
 * club or school registering players from one network keeps a usable budget
 * and one source cannot exhaust it for others. A missing Redis fails closed.
 */
export const SIGNUP_PER_SOURCE = { cap: 30, seconds: 3600 } as const;
export class SignUpLimited extends Error {
	constructor() {
		super("Sign-up limit reached");
	}
}
export async function signUpLimit(source: string, check: typeof limit = limit) {
	try {
		await check(
			"signup-source",
			source,
			SIGNUP_PER_SOURCE.cap,
			SIGNUP_PER_SOURCE.seconds,
		);
	} catch (error) {
		throw error instanceof RateLimited
			? new SignUpLimited()
			: new AuthFailure("unavailable");
	}
}
