import type { DataCollection, Event } from "@sentry/core";
import { logPath, redactText } from "./redact";

// PII scrubbing applied to every GlitchTip event, server and browser alike:
// no user, cookie, header, body, query string, email or token leaves the app.
// Stack frame file names are kept as is; their text is never user input.
const sensitiveKey =
	/cookie|authorization|password|passwd|secret|token|session|email|credential|api[_-]?key|^user$|^ip_address$|^headers$|^data$|^query_string$/i;
const maxText = 1000;

// SDK-side collection switched off, so scrubbing is a second line of defence.
export const noPersonalData: DataCollection = {
	userInfo: false,
	cookies: false,
	httpHeaders: false,
	httpBodies: [],
	urlQueryParams: false,
	stackFrameVariables: false,
	frameContextLines: 0,
	databaseQueryData: false,
	graphQL: { document: false, variables: false },
	genAI: { inputs: false, outputs: false },
	mcp: { inputs: false, outputs: false },
};
const maxDepth = 6;

function scrubValue(value: unknown, depth: number): unknown {
	if (typeof value === "string") return redactText(value, maxText);
	if (!value || typeof value !== "object" || depth >= maxDepth) {
		return typeof value === "object" && value ? "[truncated]" : value;
	}
	if (Array.isArray(value))
		return value.slice(0, 50).map((item) => scrubValue(item, depth + 1));
	const result: Record<string, unknown> = {};
	for (const [key, entry] of Object.entries(value))
		if (!sensitiveKey.test(key)) result[key] = scrubValue(entry, depth + 1);
	return result;
}

function scrubRecord(value: Record<string, unknown> | undefined) {
	return value ? (scrubValue(value, 0) as Record<string, unknown>) : undefined;
}

// Path only: query strings and fragments may carry return URLs or codes.
export function scrubUrl(value: unknown) {
	if (typeof value !== "string") return undefined;
	try {
		const url = new URL(value, "http://local.invalid");
		const path = logPath(url.pathname);
		return url.origin === "http://local.invalid"
			? path
			: `${url.origin}${path}`;
	} catch {
		return logPath(value.split(/[?#]/)[0] ?? "");
	}
}

export function scrubEvent<T extends Event>(event: T): T {
	event.user = undefined;
	if (event.request) {
		const method =
			typeof event.request.method === "string"
				? event.request.method
				: undefined;
		event.request = {
			...(method ? { method } : {}),
			...(event.request.url !== undefined
				? { url: scrubUrl(event.request.url) }
				: {}),
		};
	}
	if (typeof event.message === "string")
		event.message = redactText(event.message, maxText);
	if (event.logentry) {
		if (event.logentry.message)
			event.logentry.message = redactText(event.logentry.message, maxText);
		event.logentry.params = undefined;
	}
	if (typeof event.transaction === "string")
		event.transaction = scrubUrl(event.transaction);
	for (const exception of event.exception?.values ?? []) {
		if (exception.value) exception.value = redactText(exception.value, maxText);
		for (const frame of exception.stacktrace?.frames ?? [])
			frame.vars = undefined;
	}
	if (event.breadcrumbs)
		event.breadcrumbs = event.breadcrumbs.map(({ data: _data, ...crumb }) => ({
			...crumb,
			...(crumb.message ? { message: redactText(crumb.message, maxText) } : {}),
		}));
	event.extra = scrubRecord(event.extra);
	event.contexts = scrubRecord(event.contexts) as Event["contexts"];
	event.tags = scrubRecord(event.tags) as Event["tags"];
	return event;
}
