import {
	fenceAccounts,
	requireActiveAccount,
} from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import {
	deleteCookie,
	getCookie,
	setCookie,
} from "@tanstack/react-start/server";
import { Account, AppwriteException, ID, Users } from "node-appwrite";
import * as oidc from "openid-client";
import { z } from "zod";
import { client, configuration, identity } from "./auth-context.server";
import { mappedSession, mappedUser } from "./oauth-broker-policy";
import { confirmBrokerSession } from "./oauth-confirm";
import {
	attachIdentity,
	identityAuthority,
	identityByUser,
	identityRows,
} from "./oauth-identity.server";
import {
	type GoogleIntent,
	googleIntents,
	IdentityRefusal,
	linkDecision,
	provisionerIsolated,
	resolveCallback,
	signupEmail,
	singleIdentity,
} from "./oauth-identity-policy";
import { acceptedIdentity, googleConfiguration } from "./oauth-protocol";
import {
	consumeState,
	digest,
	randomSecret,
	requestLimit,
	saveState,
} from "./oauth-state.server";

const transactionSchema = z.strictObject({
	state: z.string(),
	nonce: z.string(),
	verifier: z.string(),
	binding: z.string(),
	session: z.string(),
	currentId: z.string().nullable(),
	locale: z.enum(["fr", "en"]),
	intent: z.enum(googleIntents),
});
function googleCredentials(appKey: string) {
	const id = process.env.START_GOOGLE_CLIENT_ID;
	const secret = process.env.START_GOOGLE_CLIENT_SECRET;
	const brokerKey = process.env.START_OAUTH_BROKER_KEY;
	if (
		process.env.START_GOOGLE_ENABLED !== "true" ||
		!id ||
		!secret ||
		!brokerKey ||
		brokerKey === appKey ||
		!process.env.START_APPWRITE_DATABASE ||
		!provisionerIsolated(process.env)
	)
		return null;
	return { id, secret, brokerKey };
}
export function googleAvailable() {
	try {
		return googleCredentials(configuration().key) !== null;
	} catch {
		return false;
	}
}
function settings() {
	const base = configuration();
	const credentials = googleCredentials(base.key);
	if (!credentials) throw new Error("OAuth unavailable");
	const { id, secret, brokerKey } = credentials;
	return {
		...base,
		brokerKey,
		oidc: googleConfiguration(id, secret),
		callback: `${base.origin}/oauth/callback`,
	};
}
const cookieName = (secure: boolean) =>
	secure ? "__Host-nfe-oidc" : "nfe-oidc-dev";
export async function beginGoogle(locale: "fr" | "en", intent: GoogleIntent) {
	const config = settings();
	identityAuthority();
	await requestLimit("oauth-start", "all");
	const current = getCookie(config.cookie.name);
	const currentId = current ? (await identity()).viewer.id : null;
	// Linking is an action of the signed-in account, never of an anonymous browser.
	if (intent === "link" && !currentId) throw new Error("OAuth unavailable");
	const state = oidc.randomState();
	const nonce = oidc.randomNonce();
	const verifier = oidc.randomPKCECodeVerifier();
	const binding = randomSecret();
	await saveState(
		"oidc",
		state,
		{
			state,
			nonce,
			verifier,
			binding: digest(binding),
			session: digest(current ?? ""),
			currentId,
			locale,
			intent,
		},
		300,
	);
	setCookie(cookieName(config.cookie.options.secure), binding, {
		...config.cookie.options,
		maxAge: 300,
	});
	return oidc.buildAuthorizationUrl(config.oidc, {
		redirect_uri: config.callback,
		response_type: "code",
		scope: "openid email",
		state,
		nonce,
		code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
		code_challenge_method: "S256",
	}).href;
}
type Authority = ReturnType<typeof identityAuthority>;
const securityPath = (locale: string, outcome: string) =>
	`/${locale}/profile/account-security?google=${outcome}`;
async function linkGoogle(
	authority: Authority,
	userId: string,
	subject: string,
) {
	const { db, databaseId } = authority;
	await requireActiveAccount(userId);
	if (
		linkDecision(await identityByUser(db, databaseId, userId), subject) ===
		"noop"
	)
		return;
	// The fence refuses an account that entered deletion before this commit.
	await attachIdentity(
		db,
		databaseId,
		{ userId, subject, event: "link", actor: userId },
		(transactionId) => fenceAccounts(transactionId, [userId]),
	);
	const stored = await identityByUser(db, databaseId, userId);
	if (stored?.subject !== subject) throw new Error("Identity unavailable");
}
/**
 * Explicit sign-up only. An existing email is refused, never linked: the
 * owner signs in first and links Google from the account settings.
 */
async function signupGoogle(
	authority: Authority,
	claims: { subject: string; email: unknown; emailVerified: unknown },
) {
	const { db, databaseId, users } = authority;
	const email = signupEmail(claims);
	let userId: string;
	try {
		userId = (await users.create({ userId: ID.unique(), email })).$id;
	} catch (error) {
		if (error instanceof AppwriteException && error.code === 409)
			throw new IdentityRefusal("collision");
		throw error;
	}
	try {
		await attachIdentity(db, databaseId, {
			userId,
			subject: claims.subject,
			event: "signup",
			actor: userId,
		});
	} catch (error) {
		// Remove only the account created by this request, and only when its
		// identity is provably absent.
		if ((await identityByUser(db, databaseId, userId)) === null) {
			await users.delete({ userId });
			throw error;
		}
	}
}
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
export async function completeGoogle(url: URL) {
	const config = settings();
	const binding = getCookie(cookieName(config.cookie.options.secure));
	deleteCookie(cookieName(config.cookie.options.secure), config.cookie.options);
	const state = url.searchParams.get("state");
	if (!binding || !state || state.length > 256)
		throw new Error("OAuth unavailable");
	const tx = transactionSchema.parse(await consumeState("oidc", state));
	try {
		const session = getCookie(config.cookie.name);
		if (tx.binding !== digest(binding) || tx.session !== digest(session ?? ""))
			throw new Error("OAuth unavailable");
		if (session && (await identity()).viewer.id !== tx.currentId)
			throw new Error("OAuth unavailable");
		const claims = await acceptedIdentity(
			config.oidc,
			url,
			tx,
			config.callback,
		);
		const { subject } = claims;
		const authority = identityAuthority();
		const lookup = () =>
			identityRows(authority.db, authority.databaseId, subject);
		let rows = await lookup();
		const decision = resolveCallback({
			intent: tx.intent,
			currentId: tx.currentId,
			found: singleIdentity(rows, { subject }),
		});
		if (decision.action === "linked") return securityPath(tx.locale, "linked");
		if (decision.action === "link") {
			await linkGoogle(authority, decision.userId, subject);
			return securityPath(tx.locale, "linked");
		}
		if (decision.action === "signup") {
			await signupGoogle(authority, claims);
			// Issuance below reads the stored mapping again, like any sign-in.
			rows = await lookup();
		}
		// Isolated broker authority: users.read + sessions.write, never users.write.
		const users = new Users(client(config).setKey(config.brokerKey));
		const expectedId = mappedUser(rows, subject, tx.currentId);
		const issued = await mappedSession(rows, subject, tx.currentId, {
			target: (userId) => users.get({ userId }),
			issue: (userId) => users.createSession({ userId }),
		});
		const issuedAccount = new Account(client(config).setSession(issued.secret));
		await confirmBrokerSession(expectedId, issued, {
			account: () => issuedAccount.get(),
			target: () => users.get({ userId: expectedId }),
			session: () => issuedAccount.getSession({ sessionId: "current" }),
			revoke: () =>
				users.deleteSession({ userId: expectedId, sessionId: issued.$id }),
		});
		try {
			await requireActiveAccount(expectedId);
		} catch (error) {
			await users.deleteSession({ userId: expectedId, sessionId: issued.$id });
			throw error;
		}
		try {
			if (session)
				await new Account(client(config).setSession(session)).deleteSession({
					sessionId: "current",
				});
		} catch {
			await users.deleteSession({ userId: expectedId, sessionId: issued.$id });
			throw new Error("Session unavailable");
		}
		setCookie(config.cookie.name, issued.secret, {
			...config.cookie.options,
			expires: new Date(issued.expire),
		});
		return decision.action === "signup"
			? `/${tx.locale}/onboarding`
			: `/${tx.locale}/private`;
	} catch (error) {
		return refusedPath(tx, error);
	}
}
