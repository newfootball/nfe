import "@tanstack/react-start/server-only";
import { AppwriteException } from "node-appwrite";
import { AuthFailure } from "./auth-context.server";

/** A Google-only account proves itself by a Google sign-in this recent. */
export const DELETION_REAUTH_WINDOW_MS = 10 * 60_000;

export type DeletionChecks = {
	/** A password sign-in without key: Appwrite's per-email abuse limit applies. */
	verify: (
		email: string,
		password: string,
	) => Promise<{ $id: string; userId: string }>;
	revoke: (userId: string, sessionId: string) => Promise<unknown>;
	now?: () => number;
};
export type DeletionOwner = {
	id: string;
	email: string;
	hasPassword: boolean;
	sessionCreatedAt: string;
};

/**
 * A session alone never deletes an account. An account with a password types
 * it again, checked by a keyless password sign-in, so Appwrite's own
 * per-email abuse limit counts the attempts; that session is deleted at once. A
 * Google-only account has no password: only a session opened by a fresh Google
 * sign-in is accepted, so a stolen older session cannot delete it.
 */
export async function reauthenticateDeletion(
	owner: DeletionOwner,
	password: string | undefined,
	deps: DeletionChecks,
) {
	if (owner.hasPassword) {
		if (!password || password.length > 256)
			throw new AuthFailure("credentials");
		let opened: { $id: string; userId: string };
		try {
			opened = await deps.verify(owner.email, password);
		} catch {
			throw new AuthFailure("credentials");
		}
		// Deleted before any refusal: no verification session outlives the check.
		try {
			await deps.revoke(opened.userId, opened.$id);
		} catch (error) {
			if (!(error instanceof AppwriteException && error.code === 404))
				throw new AuthFailure("unavailable");
		}
		if (opened.userId !== owner.id) throw new AuthFailure("credentials");
		return;
	}
	if (password !== undefined) throw new AuthFailure("invalid");
	const opened = Date.parse(owner.sessionCreatedAt);
	const now = (deps.now ?? Date.now)();
	if (
		!Number.isFinite(opened) ||
		opened > now + 60_000 ||
		now - opened > DELETION_REAUTH_WINDOW_MS
	)
		throw new AuthFailure("credentials");
}
