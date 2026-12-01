// Pure decisions for Google identities. No Appwrite, no secrets, no I/O.
import { GOOGLE_ISSUER, subjectPattern } from "./oauth-registry";

export const GOOGLE_PROVIDER = "google";
export const googleIntents = ["signin", "signup", "link"] as const;
export type GoogleIntent = (typeof googleIntents)[number];
export type LinkedIdentity = { userId: string; subject: string };
type RefusalReason =
	| "unknown"
	| "mismatch"
	| "session"
	| "taken"
	| "occupied"
	| "unverified"
	| "collision"
	| "password";
/** The reason never leaves the server except as a fixed redirect notice. */
export class IdentityRefusal extends Error {
	constructor(readonly reason: RefusalReason) {
		super("Identity unavailable");
	}
}
type CallbackDecision =
	| { action: "session"; userId: string }
	| { action: "signup" }
	| { action: "link"; userId: string }
	| { action: "linked"; userId: string };

/**
 * Decides what an accepted, signed subject may do. The intent comes from the
 * server-side transaction, never from the callback URL. Creation is reachable
 * only for an explicit sign-up without a session; everything else is refused.
 */
export function resolveCallback(input: {
	intent: GoogleIntent;
	currentId: string | null;
	found: LinkedIdentity | null;
}): CallbackDecision {
	const { intent, currentId, found } = input;
	if (intent === "link") {
		if (!currentId) throw new IdentityRefusal("session");
		if (!found) return { action: "link", userId: currentId };
		if (found.userId !== currentId) throw new IdentityRefusal("taken");
		return { action: "linked", userId: currentId };
	}
	if (found) {
		if (currentId && currentId !== found.userId)
			throw new IdentityRefusal("mismatch");
		return { action: "session", userId: found.userId };
	}
	// An unknown Google identity creates an account only without a session. Sign-in and
	// sign-up both qualify; the email checks in signupIdentity still apply.
	if (intent === "signin" && currentId) throw new IdentityRefusal("unknown");
	if (intent !== "signup" && intent !== "signin")
		throw new IdentityRefusal("unknown");
	if (currentId) throw new IdentityRefusal("session");
	return { action: "signup" };
}

/** One Google identity per account: a second subject needs an unlink first. */
export function linkDecision(existing: LinkedIdentity | null, subject: string) {
	if (!subjectPattern.test(subject)) throw new IdentityRefusal("unknown");
	if (!existing) return "attach" as const;
	if (existing.subject !== subject) throw new IdentityRefusal("occupied");
	return "noop" as const;
}

/** A new account is created only from an email Google itself verified. */
export function signupEmail(claims: {
	email?: unknown;
	emailVerified?: unknown;
}) {
	const { email, emailVerified } = claims;
	if (
		emailVerified !== true ||
		typeof email !== "string" ||
		email.length > 254 ||
		!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
	)
		throw new IdentityRefusal("unverified");
	return email;
}

/** Unlink must leave another way in: only accounts with a password qualify. */
export function unlinkDecision(input: {
	linked: boolean;
	hasPassword: boolean;
}) {
	if (!input.linked) return "noop" as const;
	if (!input.hasPassword) throw new IdentityRefusal("password");
	return "remove" as const;
}

/** Zero rows is "not linked"; anything ambiguous or malformed fails closed. */
export function singleIdentity(
	rows: readonly unknown[],
	expected: { subject?: string; userId?: string },
): LinkedIdentity | null {
	if (rows.length === 0) return null;
	const row = rows[0] as Record<string, unknown> | null;
	if (
		rows.length !== 1 ||
		!row ||
		row.issuer !== GOOGLE_ISSUER ||
		row.provider !== GOOGLE_PROVIDER ||
		typeof row.subject !== "string" ||
		!subjectPattern.test(row.subject) ||
		typeof row.userId !== "string" ||
		!row.userId ||
		row.$id !== row.userId ||
		(expected.subject !== undefined && row.subject !== expected.subject) ||
		(expected.userId !== undefined && row.userId !== expected.userId)
	)
		throw new Error("Identity unavailable");
	return { userId: row.userId, subject: row.subject };
}

/** The provisioner authority must not be any other key the app already holds. */
export function provisionerIsolated(env: Record<string, string | undefined>) {
	const key = env.START_OAUTH_PROVISIONER_KEY;
	if (!key) return false;
	return !Object.entries(env).some(
		([name, value]) =>
			name !== "START_OAUTH_PROVISIONER_KEY" &&
			(name === "START_OAUTH_BROKER_KEY" ||
				(name.startsWith("START_APPWRITE_") && name.endsWith("_KEY"))) &&
			value === key,
	);
}

/**
 * One-time registry import. `existing` holds every stored identity that shares
 * a subject or a user with the registry. Conflicts are counted, never resolved.
 */
export function importPlan(
	wanted: readonly LinkedIdentity[],
	existing: readonly LinkedIdentity[],
) {
	if (
		new Set(wanted.map((item) => item.subject)).size !== wanted.length ||
		new Set(wanted.map((item) => item.userId)).size !== wanted.length
	)
		throw new Error("Ambiguous registry");
	const create: LinkedIdentity[] = [];
	let present = 0;
	let conflicts = 0;
	for (const item of wanted) {
		const related = existing.filter(
			(row) => row.subject === item.subject || row.userId === item.userId,
		);
		if (related.length === 0) create.push(item);
		else if (
			related.every(
				(row) => row.subject === item.subject && row.userId === item.userId,
			)
		)
			present++;
		else conflicts++;
	}
	return { create, present, conflicts };
}
