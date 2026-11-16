import { randomBytes } from "node:crypto";

// The router reads the per-request nonce from this header; the server always
// overwrites it so a client can never choose the nonce.
export const cspNonceHeader = "x-nfe-csp-nonce";
export const umamiOrigin = "https://umami.msadawaheri.fr";
const imageOrigins = ["https://images.unsplash.com"];
const formOrigins = ["https://accounts.google.com"];

export type SecurityOptions = {
	https: boolean;
	mediaOrigins: readonly string[];
	reportOrigins?: readonly string[];
};

export function createCspNonce() {
	return randomBytes(16).toString("base64");
}

export function withCspNonce(request: Request, nonce: string) {
	const headers = new Headers(request.headers);
	headers.set(cspNonceHeader, nonce);
	return new Request(request, { headers });
}

export function contentSecurityPolicy(
	nonce: string,
	{ https, mediaOrigins, reportOrigins = [] }: SecurityOptions,
) {
	const media = mediaOrigins.join(" ");
	const reports = reportOrigins.join(" ");
	const directives = [
		"default-src 'self'",
		`script-src 'self' 'nonce-${nonce}' ${umamiOrigin}`,
		"style-src 'self' 'unsafe-inline'",
		`img-src 'self' data: blob: ${[...imageOrigins, media].join(" ")}`.trim(),
		`media-src 'self' blob: ${media}`.trim(),
		"font-src 'self'",
		`connect-src 'self' ${umamiOrigin} ${media} ${reports}`
			.replace(/\s+/g, " ")
			.trim(),
		"worker-src 'self'",
		"manifest-src 'self'",
		"object-src 'none'",
		"base-uri 'none'",
		`form-action 'self' ${formOrigins.join(" ")}`,
		"frame-ancestors 'none'",
	];
	if (https) directives.push("upgrade-insecure-requests");
	return directives.join("; ");
}

const baseHeaders = {
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "DENY",
	"Referrer-Policy": "strict-origin-when-cross-origin",
	"Permissions-Policy":
		"camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

// Applies to every response. Stricter route values (e.g. Referrer-Policy:
// no-referrer on signed media redirects) are kept.
export function applySecurityHeaders(
	response: Response,
	nonce: string,
	options: SecurityOptions,
) {
	const headers = new Headers(response.headers);
	for (const [name, value] of Object.entries(baseHeaders))
		if (!headers.has(name)) headers.set(name, value);
	if (options.https)
		headers.set("Strict-Transport-Security", "max-age=63072000");
	if (headers.get("content-type")?.startsWith("text/html"))
		headers.set(
			"Content-Security-Policy",
			contentSecurityPolicy(nonce, options),
		);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

export function mediaOriginsFrom(endpoint: string | undefined) {
	if (!endpoint) return [];
	try {
		const url = new URL(endpoint);
		return url.protocol === "https:" || url.protocol === "http:"
			? [url.origin]
			: [];
	} catch {
		return [];
	}
}
