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
import { Account, ID, Users } from "node-appwrite";
import * as oidc from "openid-client";
import { z } from "zod";
import {
	client,
	configuration,
	identity,
	isAppwrite,
} from "./auth-context.server";
import {
	completeCallback,
	linkIdentity,
	revokeSession,
	signupIdentity,
	startViewer,
} from "./oauth-flow.server";
import {
	attachIdentity,
	detachIdentity,
	identityAuthority,
	identityByUser,
	identityRows,
} from "./oauth-identity.server";
import {
	type GoogleIntent,
	googleIntents,
	provisionerIsolated,
} from "./oauth-identity-policy";
import { acceptedIdentity, googleConfiguration } from "./oauth-protocol";
import {
	consumeState,
	digest,
	limit,
	randomSecret,
	saveState,
	startLimit,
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
export async function beginGoogle(
	locale: "fr" | "en",
	intent: GoogleIntent,
	password?: string,
) {
	const config = settings();
	identityAuthority();
	await startLimit();
	const current = getCookie(config.cookie.name);
	const currentId = await startViewer(
		{ intent, password },
		{
			viewer: async () => {
				if (!current) return null;
				const { user } = await identity();
				return {
					id: user.$id,
					email: user.email,
					hasPassword: Boolean(user.passwordUpdate),
				};
			},
			password: {
				limit: (userId) => limit("oauth-link-auth", userId),
				// Same check as a password sign-in, with the sessions.write key.
				verify: (email, secret) =>
					new Account(
						client(config).setKey(config.key),
					).createEmailPasswordSession({ email, password: secret }),
				// Fallback by id: the provisioner's users.write, no new scope.
				revoke: (session) =>
					revokeSession(session, {
						bySecret: (secret) =>
							new Account(client(config).setSession(secret)).deleteSession({
								sessionId: "current",
							}),
						byId: (userId, sessionId) =>
							identityAuthority().users.deleteSession({ userId, sessionId }),
					}),
			},
		},
	);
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
export async function completeGoogle(url: URL) {
	const config = settings();
	const binding = getCookie(cookieName(config.cookie.options.secure));
	deleteCookie(cookieName(config.cookie.options.secure), config.cookie.options);
	const state = url.searchParams.get("state");
	if (!binding || !state || state.length > 256)
		throw new Error("OAuth unavailable");
	const tx = transactionSchema.parse(await consumeState("oidc", state));
	const session = getCookie(config.cookie.name);
	// Resolved lazily, after the binding checks: a missing provisioner refuses
	// this callback through its own notice instead of failing the request.
	const store = () => {
		const { db, databaseId, users } = identityAuthority();
		return {
			users,
			rows: (subject: string) => identityRows(db, databaseId, subject),
			byUser: (userId: string) => identityByUser(db, databaseId, userId),
			attach: attachIdentity.bind(null, db, databaseId),
		};
	};
	// Isolated broker authority: users.read + sessions.write, never users.write.
	const broker = new Users(client(config).setKey(config.brokerKey));
	const sessionAccount = (secret: string) =>
		new Account(client(config).setSession(secret));
	return completeCallback(tx, {
		presented: {
			binding: digest(binding),
			session: digest(session ?? ""),
			signedIn: Boolean(session),
		},
		viewerId: async () => (await identity()).viewer.id,
		claims: () => acceptedIdentity(config.oidc, url, tx, config.callback),
		rows: (subject) => store().rows(subject),
		link: (item) =>
			linkIdentity(item, {
				active: requireActiveAccount,
				byUser: store().byUser,
				// The fence refuses an account that entered deletion before this commit.
				attach: (identity) =>
					store().attach(
						{ ...identity, event: "link", actor: identity.userId },
						(transactionId) => fenceAccounts(transactionId, [identity.userId]),
					),
			}),
		signup: (claims) => {
			const { users, byUser, attach } = store();
			return signupIdentity(claims, {
				create: async (email) =>
					(await users.create({ userId: ID.unique(), email })).$id,
				attach: (identity) =>
					attach({ ...identity, event: "signup", actor: identity.userId }),
				byUser,
				remove: async (userId) => {
					try {
						await users.delete({ userId });
					} catch (error) {
						// Already gone, for instance after a lost answer: nothing left.
						if (!isAppwrite(error, 404)) throw error;
					}
				},
				wait: (attempt) =>
					new Promise((resolve) => setTimeout(resolve, 200 * attempt)),
				// No account id, email or subject: `oauth:identity orphans` finds it.
				trace: (event) => console.error(JSON.stringify({ oauth: event })),
			});
		},
		forget: (identity) => {
			const { db, databaseId } = identityAuthority();
			return detachIdentity(db, databaseId, { ...identity, actor: "system" });
		},
		target: (userId) => broker.get({ userId }),
		issue: (userId) => broker.createSession({ userId }),
		issuedAccount: (issued) => sessionAccount(issued.secret).get(),
		issuedSession: (issued) =>
			sessionAccount(issued.secret).getSession({ sessionId: "current" }),
		revoke: (userId, sessionId) => broker.deleteSession({ userId, sessionId }),
		active: requireActiveAccount,
		endPrevious: () =>
			sessionAccount(session ?? "").deleteSession({ sessionId: "current" }),
		publish: (issued) =>
			setCookie(config.cookie.name, issued.secret, {
				...config.cookie.options,
				expires: new Date(issued.expire),
			}),
	});
}
