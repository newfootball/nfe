import { safeReturnPath } from "./auth-policy";
import type { Locale } from "./messages";

export const AUTH_ACTIONS = [
	"like",
	"favorite",
	"comment",
	"follow",
	"message",
] as const;
export type AuthAction = (typeof AUTH_ACTIONS)[number];

// What a guest asked for before signing in. It lives in this tab's
// sessionStorage only, so a crafted link can never trigger an action: it is
// written by the guest's own click and survives the Google round trip.
type Pending = {
	returnTo: string;
	action?: AuthAction;
	target?: string;
	at: number;
	returned?: boolean;
};
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "nfe-auth-intent";
export const INTENT_TTL = 15 * 60_000;

function store(): Store | null {
	try {
		return typeof window === "undefined" ? null : window.sessionStorage;
	} catch {
		return null;
	}
}
function read(locale: Locale, s: Store | null, now: number): Pending | null {
	try {
		const raw = s?.getItem(KEY);
		if (!raw) return null;
		const value = JSON.parse(raw) as Partial<Pending>;
		const valid =
			typeof value.returnTo === "string" &&
			typeof value.at === "number" &&
			now - value.at >= 0 &&
			now - value.at < INTENT_TTL &&
			safeReturnPath(value.returnTo, locale) === value.returnTo &&
			(value.action === undefined ||
				(AUTH_ACTIONS.includes(value.action) &&
					typeof value.target === "string" &&
					value.target.length > 0));
		if (valid) return value as Pending;
		s?.removeItem(KEY);
	} catch {
		try {
			s?.removeItem(KEY);
		} catch {}
	}
	return null;
}
function write(s: Store | null, value: Pending | null) {
	try {
		if (value) s?.setItem(KEY, JSON.stringify(value));
		else s?.removeItem(KEY);
	} catch {}
}

/** Records the action a guest started; signing in resumes it once. */
export function rememberIntent(
	locale: Locale,
	intent: { returnTo: string; action: AuthAction; target: string },
	s = store(),
	now = Date.now(),
) {
	if (safeReturnPath(intent.returnTo, locale) !== intent.returnTo) return;
	write(s, { ...intent, at: now });
}

/**
 * Keeps the pending action only when this sign-in was opened for it; any other
 * sign-in (header link, guarded page) keeps the place but drops the action.
 */
export function rememberReturn(
	locale: Locale,
	returnTo: string,
	reason?: AuthAction,
	s = store(),
	now = Date.now(),
) {
	const current = read(locale, s, now);
	if (
		current?.returnTo === returnTo &&
		current.action === reason &&
		!current.returned
	)
		return;
	if (!returnTo || safeReturnPath(returnTo, locale) !== returnTo)
		return write(s, null);
	write(s, { returnTo, at: now });
}

/**
 * Where a just-signed-in viewer should go back to, at most once. Sign-in pages
 * and onboarding come first: the return happens when they are done.
 */
export function resumePath(
	locale: Locale,
	pathname: string,
	s = store(),
	now = Date.now(),
) {
	const current = read(locale, s, now);
	if (!current || current.returned) return null;
	if (/^\/(?:fr|en)\/(?:sign-in|sign-up|onboarding)$/.test(pathname))
		return null;
	write(s, current.action ? { ...current, returned: true } : null);
	return current.returnTo === pathname ? null : current.returnTo;
}

/** Consumes the pending action for this target, if it is the one waiting. */
export function takeIntent(
	locale: Locale,
	action: AuthAction,
	target: string,
	s = store(),
	now = Date.now(),
) {
	const current = read(locale, s, now);
	if (current?.action !== action || current.target !== target) return false;
	write(s, null);
	return true;
}
