import { requireActiveAccount } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import {
	deleteCookie,
	getCookie,
	getRequest,
	setCookie,
} from "@tanstack/react-start/server";
import { Account, ID, type Models } from "node-appwrite";
import {
	type AuthError,
	AuthFailure,
	authReason,
	boundary,
	client,
	identity,
	isAppwrite,
	mutation,
} from "./auth-context.server";
import type { AuthInput } from "./auth-input";
import { clientSource } from "./client-source";
import { SignUpLimited, signInLimit, signUpLimit } from "./oauth-state.server";

export function readSession() {
	return boundary(async () => {
		try {
			return (await identity()).viewer;
		} catch (error) {
			if (error instanceof AuthFailure && error.reason === "unauthorized")
				return null;
			throw error;
		}
	});
}
// The account endpoint keeps Appwrite account policies. The sessions.write key
// skips Appwrite's per-IP abuse limit, which would see the app server's address
// for every visitor; signUpLimit caps each client address instead.
async function createPasswordAccount(
	config: ReturnType<typeof mutation>,
	data: { email: string; password: string; name?: string },
) {
	await signUpLimit(clientSource(getRequest()));
	try {
		await new Account(client(config).setKey(config.key)).create({
			userId: ID.unique(),
			email: data.email,
			password: data.password,
			name: data.name,
		});
	} catch (error) {
		if (isAppwrite(error, 429)) throw new SignUpLimited();
		throw new AuthFailure("credentials");
	}
}
const signUpReason = (error: unknown) =>
	error instanceof SignUpLimited ? ("limited" as const) : authReason(error);
export function authenticate(
	input: AuthInput<{ email: string; password: string; name?: string }>,
	signup: boolean,
) {
	return boundary<{ authenticated: true }, AuthError | "limited">(
		async () => {
			const config = mutation();
			if (!input.valid) throw new AuthFailure("credentials");
			const data = input.data;
			await signInLimit(data.email);
			if (signup) await createPasswordAccount(config, data);
			let session: Models.Session;
			try {
				session = await new Account(
					client(config).setKey(config.key),
				).createEmailPasswordSession({
					email: data.email,
					password: data.password,
				});
			} catch {
				throw new AuthFailure("credentials");
			}
			if (!session.secret || Date.parse(session.expire) <= Date.now())
				throw new AuthFailure("unavailable");
			const issuedAccount = new Account(
				client(config).setSession(session.secret),
			);
			try {
				await requireActiveAccount((await issuedAccount.get()).$id);
			} catch (error) {
				await issuedAccount.deleteSession({ sessionId: "current" });
				throw error;
			}
			// Revoke the previous browser session when switching identity.
			const previous = getCookie(config.cookie.name);
			if (previous) {
				try {
					await new Account(client(config).setSession(previous)).deleteSession({
						sessionId: "current",
					});
				} catch (error) {
					if (!isAppwrite(error, 401, 403, 404)) {
						await new Account(
							client(config).setSession(session.secret),
						).deleteSession({ sessionId: "current" });
						throw new AuthFailure("unavailable");
					}
				}
			}
			setCookie(config.cookie.name, session.secret, {
				...config.cookie.options,
				expires: new Date(session.expire),
			});
			return { authenticated: true as const };
		},
		{ mapError: signUpReason },
	);
}
export function endSession() {
	return boundary(async () => {
		const config = mutation();
		const secret = getCookie(config.cookie.name);
		if (secret) {
			try {
				await new Account(client(config).setSession(secret)).deleteSession({
					sessionId: "current",
				});
			} catch (error) {
				if (!isAppwrite(error, 401, 403, 404)) throw error;
			}
		}
		deleteCookie(config.cookie.name, config.cookie.options);
		return { authenticated: false as const };
	});
}
export function readPrivate() {
	return boundary(async () => (await identity()).viewer);
}
export function readAdmin() {
	return boundary(async () => {
		const { viewer } = await identity();
		if (viewer.role !== "admin") throw new AuthFailure("forbidden");
		return { id: viewer.id, role: viewer.role };
	});
}
export function renameSelf(input: AuthInput<{ name: string }>) {
	return boundary(async () => {
		mutation();
		const { account } = await identity();
		if (!input.valid) throw new AuthFailure("invalid");
		await account.updateName({ name: input.data.name });
		return { updated: true as const };
	});
}
