import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import {
	type AuthAction,
	rememberIntent,
	resumePath,
	takeIntent,
} from "./auth-intent";
import { safeReturnPath } from "./auth-policy";
import type { Locale } from "./messages";

/**
 * Sends a guest to sign-in, keeping the action to resume once signed in. The
 * guest comes back to the current page, or to `page` when the action lives
 * there (or the current page cannot be returned to).
 */
export function useSignInFor(locale: Locale) {
	const navigate = useNavigate(),
		pathname = useLocation({ select: (location) => location.pathname });
	return (action: AuthAction, target: string, page: string, stay = true) => {
		const returnTo =
			stay && safeReturnPath(pathname, locale) === pathname ? pathname : page;
		rememberIntent(locale, { returnTo, action, target });
		return navigate({
			to: "/$locale/sign-in",
			params: { locale },
			search: { returnTo, reason: action },
		});
	};
}

/** Runs the action a guest started, once, as soon as the viewer is known. */
export function useResumeIntent(
	locale: Locale,
	action: AuthAction,
	target: string,
	ready: boolean,
	run: () => void,
) {
	const latest = useRef(run);
	latest.current = run;
	useEffect(() => {
		if (ready && takeIntent(locale, action, target)) latest.current();
	}, [locale, action, target, ready]);
}

/** Brings a viewer who signed in through Google or onboarding back to their page. */
export function useResumeAfterSignIn(locale: Locale, signedIn: boolean) {
	const navigate = useNavigate(),
		pathname = useLocation({ select: (location) => location.pathname });
	useEffect(() => {
		if (!signedIn) return;
		const path = resumePath(locale, pathname);
		if (path) void navigate({ to: path, replace: true });
	}, [locale, pathname, signedIn, navigate]);
}
