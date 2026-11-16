// Request plumbing for the production entry: path decoding and request ids.
export const requestIdHeader = "X-Request-Id";

export function newRequestId() {
	return crypto.randomUUID().slice(0, 8);
}

// A malformed escape such as `%E0` is a client error, never a server failure.
export function decodePath(pathname: string) {
	try {
		return decodeURIComponent(pathname);
	} catch {
		return undefined;
	}
}

// The app reads the id from the forwarded request; a client-supplied value is
// always replaced so logs cannot be forged or correlated by the caller.
export function forwardRequest(request: Request, url: URL, requestId: string) {
	const forwarded = new Request(url, request);
	forwarded.headers.set(requestIdHeader, requestId);
	return forwarded;
}

export function withRequestId(response: Response, requestId: string) {
	try {
		response.headers.set(requestIdHeader, requestId);
		return response;
	} catch {
		const copy = new Response(response.body, response);
		copy.headers.set(requestIdHeader, requestId);
		return copy;
	}
}
