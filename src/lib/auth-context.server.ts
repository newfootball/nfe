import "@tanstack/react-start/server-only";
import {
	deleteCookie,
	getCookie,
	getRequest,
	setResponseHeader,
} from "@tanstack/react-start/server";
import { Account, AppwriteException, Client, TablesDB } from "node-appwrite";
import { requireActiveAccount } from "./account-lifecycle-anchor.server";
import { isTrustedMutation, sessionCookiePolicy } from "./auth-policy";
import { requestMemo } from "./request-memo";
import { reportUnexpected } from "./server-failure.server";

export type AuthError =
	| "credentials"
	| "unauthorized"
	| "forbidden"
	| "unavailable"
	| "origin"
	| "invalid";
export type Viewer = { id: string; name: string; role: "member" | "admin" };
export class AuthFailure extends Error {
	constructor(readonly reason: AuthError) {
		super("Authentication request failed");
	}
}
export function configuration() {
	const origin = process.env.START_APP_ORIGIN;
	const endpoint = process.env.START_APPWRITE_ENDPOINT;
	const project = process.env.START_APPWRITE_PROJECT;
	const key = process.env.START_APPWRITE_SESSION_KEY;
	if (!origin || !endpoint || !project || !key)
		throw new AuthFailure("unavailable");
	const cookie = sessionCookiePolicy(
		origin,
		process.env.START_AUTH_ALLOW_HTTP_LOOPBACK === "true",
	);
	const backend = new URL(endpoint);
	if (
		backend.protocol !== "https:" &&
		!(
			process.env.START_AUTH_ALLOW_HTTP_LOOPBACK === "true" &&
			backend.protocol === "http:" &&
			["127.0.0.1", "localhost"].includes(backend.hostname)
		)
	)
		throw new AuthFailure("unavailable");
	return { origin, endpoint, project, key, cookie };
}
export function privateResponse() {
	setResponseHeader("Cache-Control", "private, no-store");
	setResponseHeader("Vary", "Cookie");
}
export function client(config: ReturnType<typeof configuration>) {
	// Never store a mutable client in module scope or use an admin client for private data.
	return new Client().setEndpoint(config.endpoint).setProject(config.project);
}
type BoundaryResult<T, E extends string> =
	| { ok: true; value: T }
	| { ok: false; error: E | "unavailable" };
type BoundaryOptions<E extends string> = {
	module?: string;
	mapError?: (error: unknown) => E | undefined;
};
// Maps an expected failure to its public error; anything else is logged and
// returned as "unavailable" without serializing SDK errors or configuration.
export async function boundary<T, E extends string = AuthError>(
	run: () => Promise<T>,
	{
		module = "auth",
		mapError = authReason as (error: unknown) => E | undefined,
	}: BoundaryOptions<E> = {},
): Promise<BoundaryResult<T, E>> {
	privateResponse();
	try {
		return { ok: true, value: await run() };
	} catch (error) {
		const mapped = mapError(error);
		if (mapped !== undefined) return { ok: false, error: mapped };
		reportUnexpected(module, error);
		return { ok: false, error: "unavailable" };
	}
}
export function authReason(error: unknown) {
	return error instanceof AuthFailure ? error.reason : undefined;
}
// Public variant: a failed credential check is reported as "unauthorized".
export function viewerReason(error: unknown) {
	const reason = authReason(error);
	return reason === "credentials" ? "unauthorized" : reason;
}
export function isAppwrite(
	error: unknown,
	...codes: number[]
): error is AppwriteException {
	return (
		error instanceof AppwriteException &&
		(codes.length === 0 || codes.includes(error.code))
	);
}
export function appwriteDatabaseId() {
	const id = process.env.START_APPWRITE_DATABASE;
	if (!id) throw new AuthFailure("unavailable");
	return id;
}
// A role key must never equal the session key, nor any key named in
// distinctFrom ("all": every other START_APPWRITE_*_KEY).
export function roleKey(
	name: string,
	{ distinctFrom = [] }: { distinctFrom?: readonly string[] | "all" } = {},
) {
	const key = process.env[name];
	const others =
		distinctFrom === "all"
			? Object.keys(process.env).filter(
					(other) =>
						other !== name &&
						other.startsWith("START_APPWRITE_") &&
						other.endsWith("_KEY"),
				)
			: ["START_APPWRITE_SESSION_KEY", ...distinctFrom];
	if (!key || others.some((other) => process.env[other] === key))
		throw new AuthFailure("unavailable");
	return key;
}
export function roleDB(
	name: string,
	options?: { distinctFrom?: readonly string[] | "all" },
) {
	return new TablesDB(client(configuration()).setKey(roleKey(name, options)));
}
type TransactionDB = Pick<TablesDB, "createTransaction" | "updateTransaction">;
// Commits on success; rolls back (best effort) and rethrows on failure.
export async function withTransaction<T>(
	db: TransactionDB,
	run: (transactionId: string) => Promise<T>,
) {
	const transactionId = (await db.createTransaction({ ttl: 60 })).$id;
	try {
		const value = await run(transactionId);
		await db.updateTransaction({ transactionId, commit: true });
		return value;
	} catch (error) {
		try {
			await db.updateTransaction({ transactionId, rollback: true });
		} catch {}
		throw error;
	}
}
export function mutation() {
	const config = configuration();
	if (!isTrustedMutation(getRequest(), config.origin))
		throw new AuthFailure("origin");
	return config;
}
const identities = requestMemo<Awaited<ReturnType<typeof resolveIdentity>>>();
function currentRequest() {
	try {
		return getRequest();
	} catch {
		return null;
	}
}
// One session check per request and session secret; never shared across requests.
export async function identity() {
	const config = configuration();
	const secret = getCookie(config.cookie.name);
	if (!secret) throw new AuthFailure("unauthorized");
	return identities(currentRequest(), secret, () =>
		resolveIdentity(config, secret),
	);
}
async function resolveIdentity(
	config: ReturnType<typeof configuration>,
	secret: string,
) {
	const account = new Account(client(config).setSession(secret));
	try {
		const [user, session] = await Promise.all([
			account.get(),
			account.getSession({ sessionId: "current" }),
		]);
		if (!user.status) throw new AuthFailure("unauthorized");
		if (Date.parse(session.expire) <= Date.now())
			throw new AuthFailure("unauthorized");
		await requireActiveAccount(user.$id);
		const viewer: Viewer = {
			id: user.$id,
			name: user.name,
			role: user.labels.includes("admin") ? "admin" : "member",
		};
		return {
			account,
			viewer,
			user,
			session,
			sessionClient: client(config).setSession(secret),
		};
	} catch (error) {
		if (error instanceof AuthFailure || isAppwrite(error, 401, 403, 404)) {
			deleteCookie(config.cookie.name, config.cookie.options);
			throw new AuthFailure("unauthorized");
		}
		throw error;
	}
}
