// Google flow decisions in the order they must run. Every side effect is
// injected, so the order is tested without Appwrite, Redis or a request.
import "@tanstack/react-start/server-only";
import { AppwriteException } from "node-appwrite";
import { mappedSession, mappedUser } from "./oauth-broker-policy";
import { confirmBrokerSession } from "./oauth-confirm";
import {
	type GoogleIntent,
	IdentityRefusal,
	type LinkedIdentity,
	linkDecision,
	resolveCallback,
	signupEmail,
	singleIdentity,
	unlinkDecision,
} from "./oauth-identity-policy";

type Viewer = { id: string; email: string; hasPassword: boolean };
export type VerificationSession = {
	$id: string;
	userId: string;
	secret: string;
};

/**
 * Deletes a verification session with its own secret, then by its id when the
 * secret is missing or refused. A session already gone counts as deleted; only a
 * failure of both reaches the caller.
 */
export async function revokeSession(
	session: VerificationSession,
	deps: {
		bySecret: (secret: string) => Promise<unknown>;
		byId: (userId: string, sessionId: string) => Promise<unknown>;
	},
) {
	if (session.secret) {
		try {
			await deps.bySecret(session.secret);
			return;
		} catch {}
	}
	try {
		await deps.byId(session.userId, session.$id);
	} catch (error) {
		// Already gone, for instance after a lost answer to the first deletion.
		if (!(error instanceof AppwriteException && error.code === 404))
			throw error;
	}
}

export type PasswordChecks = {
	limit: (userId: string) => Promise<unknown>;
	verify: (email: string, password: string) => Promise<VerificationSession>;
	revoke: (session: VerificationSession) => Promise<unknown>;
};

/**
 * Re-authentication before a link. The password is checked against the
 * viewer's own email only, attempts are counted per account, and the session
 * opened to check it is deleted before anything else happens. The password is
 * never stored or logged, and every refusal looks the same to the caller.
 */
export async function confirmPassword(
	viewer: Viewer,
	password: unknown,
	checks: PasswordChecks,
) {
	if (
		!viewer.hasPassword ||
		typeof password !== "string" ||
		password.length < 1 ||
		password.length > 256
	)
		throw new IdentityRefusal("password");
	await checks.limit(viewer.id);
	let opened: VerificationSession;
	try {
		opened = await checks.verify(viewer.email, password);
	} catch {
		throw new IdentityRefusal("password");
	}
	// Deleted before any refusal: no verification session may outlive the check.
	await checks.revoke(opened);
	if (!opened.secret || opened.userId !== viewer.id)
		throw new IdentityRefusal("password");
}

/**
 * Who starts the flow. Sign-in and sign-up only record the current account, if
 * any. A link needs a signed-in account and its password, entered just now.
 */
export async function startViewer(
	input: { intent: GoogleIntent; password?: unknown },
	deps: { viewer: () => Promise<Viewer | null>; password: PasswordChecks },
) {
	const viewer = await deps.viewer();
	if (input.intent !== "link") {
		if (input.password !== undefined) throw new Error("OAuth unavailable");
		return viewer?.id ?? null;
	}
	// Linking is an action of the signed-in account, never of an anonymous browser.
	if (!viewer) throw new IdentityRefusal("session");
	await confirmPassword(viewer, input.password, deps.password);
	return viewer.id;
}

export async function linkIdentity(
	item: LinkedIdentity,
	deps: {
		active: (userId: string) => Promise<unknown>;
		byUser: (userId: string) => Promise<LinkedIdentity | null>;
		attach: (item: LinkedIdentity) => Promise<unknown>;
	},
) {
	await deps.active(item.userId);
	if (linkDecision(await deps.byUser(item.userId), item.subject) === "noop")
		return;
	await deps.attach(item);
	const stored = await deps.byUser(item.userId);
	if (stored?.subject !== item.subject) throw new Error("Identity unavailable");
}

type Claims = { subject: string; email?: unknown; emailVerified?: unknown };
export type SignupDeps = {
	create: (email: string) => Promise<string>;
	attach: (item: LinkedIdentity) => Promise<unknown>;
	byUser: (userId: string) => Promise<LinkedIdentity | null>;
	/** Must succeed when the account is already gone. */
	remove: (userId: string) => Promise<unknown>;
	wait: (attempt: number) => Promise<unknown>;
	/** Operator trace: an event name, never an identifier. */
	trace: (event: "signup-orphan") => void;
};
const cleanupAttempts = 3;
async function settleSignup(userId: string, deps: SignupDeps) {
	for (let attempt = 1; attempt <= cleanupAttempts; attempt++) {
		try {
			// The commit answer may have been lost: a stored identity is a success.
			if ((await deps.byUser(userId)) !== null) return "attached" as const;
			await deps.remove(userId);
			return "removed" as const;
		} catch {
			if (attempt < cleanupAttempts) await deps.wait(attempt);
		}
	}
	return "orphan" as const;
}
/**
 * Explicit sign-up only. An existing email is refused, never linked: the
 * owner signs in first and links Google from the account settings.
 */
export async function signupIdentity(claims: Claims, deps: SignupDeps) {
	const email = signupEmail(claims);
	let userId: string;
	try {
		userId = await deps.create(email);
	} catch (error) {
		if (error instanceof AppwriteException && error.code === 409)
			throw new IdentityRefusal("collision");
		throw error;
	}
	try {
		await deps.attach({ userId, subject: claims.subject });
	} catch (error) {
		// Remove only the account created by this request, and only when its
		// identity is provably absent. Both steps are retried a bounded number of
		// times; an account that can be neither confirmed nor removed is traced.
		const settled = await settleSignup(userId, deps);
		if (settled === "attached") return;
		if (settled === "orphan") deps.trace("signup-orphan");
		throw error;
	}
}

export async function unlinkIdentity(
	user: { id: string; hasPassword: boolean },
	deps: {
		limit: (userId: string) => Promise<unknown>;
		byUser: (userId: string) => Promise<LinkedIdentity | null>;
		detach: (item: LinkedIdentity) => Promise<unknown>;
	},
) {
	await deps.limit(user.id);
	const linked = await deps.byUser(user.id);
	// Appwrite records passwordUpdate only once a password exists.
	const decision = unlinkDecision({
		linked: linked !== null,
		hasPassword: user.hasPassword,
	});
	if (decision === "remove" && linked) await deps.detach(linked);
}

const securityPath = (locale: string, outcome: string) =>
	`/${locale}/profile/account-security?google=${outcome}`;
function refusedPath(
	tx: { locale: string; intent: GoogleIntent },
	error: unknown,
) {
	const reason = error instanceof IdentityRefusal ? error.reason : null;
	if (tx.intent === "link")
		return securityPath(
			tx.locale,
			reason === "taken" || reason === "occupied" ? reason : "failed",
		);
	if (reason === "collision")
		return `/${tx.locale}/sign-in?notice=google-account-exists`;
	if (reason === "unknown" && tx.intent === "signin")
		return `/${tx.locale}/sign-in?notice=google-no-account`;
	return `/${tx.locale}/sign-in?oauth=failed`;
}

/**
 * An account removed outside the deletion lifecycle, for instance from the
 * Appwrite console, leaves its identity behind. Only a definite 404 counts.
 */
async function accountGone(
	userId: string,
	target: (userId: string) => Promise<unknown>,
) {
	try {
		await target(userId);
		return false;
	} catch (error) {
		if (
			error instanceof AppwriteException &&
			error.code === 404 &&
			error.type === "user_not_found"
		)
			return true;
		throw error;
	}
}

type Issued = { $id: string; userId: string; secret: string; expire: string };
type Target = { $id: string; status: boolean; mfa: boolean };
export type CallbackDeps<T extends Issued> = {
	/** Digests of the cookies this browser presents on the callback. */
	presented: { binding: string; session: string; signedIn: boolean };
	viewerId: () => Promise<string>;
	claims: () => Promise<Claims>;
	rows: (subject: string) => Promise<readonly unknown[]>;
	link: (item: LinkedIdentity) => Promise<unknown>;
	signup: (claims: Claims) => Promise<unknown>;
	/** Removes a stored identity whose account no longer exists. */
	forget: (item: LinkedIdentity) => Promise<unknown>;
	target: (userId: string) => Promise<Target>;
	issue: (userId: string) => Promise<T>;
	issuedAccount: (issued: T) => Promise<Target>;
	issuedSession: (
		issued: T,
	) => Promise<{ $id: string; userId: string; expire: string }>;
	revoke: (userId: string, sessionId: string) => Promise<unknown>;
	active: (userId: string) => Promise<unknown>;
	endPrevious: () => Promise<unknown>;
	publish: (issued: T) => void;
};
/**
 * Completes a consumed transaction and returns where the browser goes next.
 * A link or a refused sign-up never issues a session.
 */
export async function completeCallback<T extends Issued>(
	tx: {
		binding: string;
		session: string;
		currentId: string | null;
		locale: "fr" | "en";
		intent: GoogleIntent;
	},
	deps: CallbackDeps<T>,
) {
	try {
		const { presented } = deps;
		if (tx.binding !== presented.binding || tx.session !== presented.session)
			throw new Error("OAuth unavailable");
		if (presented.signedIn && (await deps.viewerId()) !== tx.currentId)
			throw new Error("OAuth unavailable");
		const claims = await deps.claims();
		const { subject } = claims;
		let rows = await deps.rows(subject);
		let found = singleIdentity(rows, { subject });
		if (found && (await accountGone(found.userId, deps.target))) {
			await deps.forget(found);
			rows = [];
			found = null;
		}
		const decision = resolveCallback({
			intent: tx.intent,
			currentId: tx.currentId,
			found,
		});
		if (decision.action === "linked") return securityPath(tx.locale, "linked");
		if (decision.action === "link") {
			await deps.link({ userId: decision.userId, subject });
			return securityPath(tx.locale, "linked");
		}
		if (decision.action === "signup") {
			await deps.signup(claims);
			// Issuance below reads the stored mapping again, like any sign-in.
			rows = await deps.rows(subject);
		}
		const expectedId = mappedUser(rows, subject, tx.currentId);
		const issued = await mappedSession(rows, subject, tx.currentId, {
			target: deps.target,
			issue: deps.issue,
		});
		const revoke = () => deps.revoke(expectedId, issued.$id);
		await confirmBrokerSession(expectedId, issued, {
			account: () => deps.issuedAccount(issued),
			target: () => deps.target(expectedId),
			session: () => deps.issuedSession(issued),
			revoke,
		});
		try {
			await deps.active(expectedId);
		} catch (error) {
			await revoke();
			throw error;
		}
		try {
			if (presented.signedIn) await deps.endPrevious();
		} catch {
			await revoke();
			throw new Error("Session unavailable");
		}
		deps.publish(issued);
		return decision.action === "signup"
			? `/${tx.locale}/onboarding`
			: `/${tx.locale}/profile`;
	} catch (error) {
		return refusedPath(tx, error);
	}
}
