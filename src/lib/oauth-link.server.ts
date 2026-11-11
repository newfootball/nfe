import "@tanstack/react-start/server-only";
import {
	AuthFailure,
	boundary,
	identity,
	mutation,
} from "./auth-context.server";
import { googleAvailable } from "./oauth.server";
import { unlinkIdentity } from "./oauth-flow.server";
import {
	detachIdentity,
	identityAuthority,
	identityByUser,
} from "./oauth-identity.server";
import { IdentityRefusal } from "./oauth-identity-policy";
import { requestLimit } from "./oauth-state.server";
import type { Validated } from "./profile-input";

/** Never returns the Google subject or email: only what the settings page shows. */
export function googleLinkStatus() {
	return boundary(async () => {
		const { user } = await identity();
		const hasPassword = Boolean(user.passwordUpdate);
		if (!googleAvailable())
			return { available: false, linked: false, hasPassword };
		const { db, databaseId } = identityAuthority();
		const linked = (await identityByUser(db, databaseId, user.$id)) !== null;
		return { available: true, linked, hasPassword };
	});
}
export function unlinkGoogle(input: Validated<Record<string, never>>) {
	return boundary(async () => {
		mutation();
		if (!input.valid) throw new AuthFailure("invalid");
		const { user } = await identity();
		if (!googleAvailable()) throw new AuthFailure("unavailable");
		try {
			await unlinkIdentity(
				{ id: user.$id, hasPassword: Boolean(user.passwordUpdate) },
				{
					limit: (userId) => requestLimit("oauth-unlink", userId),
					byUser: (userId) => {
						const { db, databaseId } = identityAuthority();
						return identityByUser(db, databaseId, userId);
					},
					detach: (linked) => {
						const { db, databaseId } = identityAuthority();
						return detachIdentity(db, databaseId, {
							...linked,
							actor: user.$id,
						});
					},
				},
			);
		} catch (error) {
			if (error instanceof IdentityRefusal) throw new AuthFailure("forbidden");
			throw error;
		}
		return { linked: false as const };
	});
}
