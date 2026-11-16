import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

// Set by server/security.ts for every request; absent in dev (no CSP sent) and
// outside a request (router unit tests).
export const cspNonceHeader = "x-nfe-csp-nonce";
const noncePattern = /^[A-Za-z0-9+/]{22}==$/;

export const readCspNonce = createIsomorphicFn()
	.server(() => {
		try {
			const value = getRequestHeader(cspNonceHeader);
			return value && noncePattern.test(value) ? value : undefined;
		} catch {
			return undefined;
		}
	})
	.client((): string | undefined => undefined);
