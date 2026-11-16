import { afterAll, afterEach, expect, test } from "bun:test";
import * as Sentry from "@sentry/bun";
import { createTransport, type Event } from "@sentry/core";
import { clientForbiddenEnvNames, validateRuntimeEnv } from "../server/env";
import {
	type ErrorContext,
	errorTrackingConfig,
	glitchtipOrigins,
	installErrorTracker,
	trackAlert,
	trackError,
} from "../server/error-tracking";
import {
	reportBoundaryFailure,
	takeBoundaryFailures,
} from "../server/failures";
import { createGlitchtipTracker } from "../server/glitchtip";
import { scrubEvent } from "../server/scrub";
import { contentSecurityPolicy } from "../server/security";
import { startClientErrorTracking } from "../src/lib/error-tracking";

const dsn = "https://public123@glitchtip.example.com/7";

afterEach(() => {
	installErrorTracker(undefined);
	takeBoundaryFailures();
});
afterAll(() => Sentry.close(1000));

test("tracking stays off without a DSN and reads release and environment", () => {
	expect(errorTrackingConfig({})).toBeUndefined();
	expect(errorTrackingConfig({ START_GLITCHTIP_DSN: " " })).toBeUndefined();
	expect(errorTrackingConfig({ START_GLITCHTIP_DSN: dsn })).toEqual({
		dsn,
		environment: "production",
	});
	expect(
		errorTrackingConfig({
			START_GLITCHTIP_DSN: dsn,
			START_GLITCHTIP_ENVIRONMENT: "staging",
			START_RELEASE: "3f2a9c1",
		}),
	).toEqual({ dsn, environment: "staging", release: "3f2a9c1" });
});

test("a malformed DSN fails boot validation and the DSN never reaches the client", () => {
	const result = validateRuntimeEnv({
		START_GLITCHTIP_DSN: "https://glitchtip.example.com/not-a-project",
	});
	expect(result.ok).toBe(false);
	if (!result.ok)
		expect(result.problems.invalid.join(" ")).toContain("START_GLITCHTIP_DSN");
	expect(clientForbiddenEnvNames).toContain("START_GLITCHTIP_DSN");
});

test("without a tracker reporting is a no-op, and a failing tracker never throws", () => {
	expect(() => trackError(new Error("boom"))).not.toThrow();
	installErrorTracker({
		captureError() {
			throw new Error("transport down");
		},
		captureAlert() {
			throw new Error("transport down");
		},
		flush: async () => false,
	});
	expect(() => trackError(new Error("boom"))).not.toThrow();
	expect(() => trackAlert("consumer_failed", { status: 500 })).not.toThrow();
});

test("boundary failures reach the tracker with their module and request id", () => {
	const seen: [unknown, ErrorContext | undefined][] = [];
	installErrorTracker({
		captureError: (error, context) => seen.push([error, context]),
		captureAlert() {},
		flush: async () => true,
	});
	const error = new Error("appwrite down");
	reportBoundaryFailure("feed", error, "abc12345", () => {});
	expect(seen).toEqual([[error, { module: "feed", requestId: "abc12345" }]]);
});

test("scrubbing removes users, cookies, headers, query strings, emails and tokens", () => {
	const event = scrubEvent({
		message: "login failed for jane@example.com",
		user: { email: "jane@example.com", ip_address: "10.0.0.1" },
		request: {
			url: "https://nfe-foot.com/fr/auth?code=secret-code&next=/x",
			method: "POST",
			cookies: { "__Host-nfe-session": "s" },
			headers: { authorization: "Bearer abc.def.ghi" },
			data: { password: "hunter2" },
			query_string: "code=secret-code",
		},
		exception: {
			values: [
				{
					type: "Error",
					value: "Authorization: Bearer abc.def.ghi token=xyz",
					stacktrace: {
						frames: [
							{
								filename: "node_modules/@sentry/core/build/esm/index.js",
								vars: { password: "hunter2" },
							},
						],
					},
				},
			],
		},
		breadcrumbs: [{ message: "mail jane@example.com", data: { url: "/x?y" } }],
		extra: { sessionId: "abc", note: "contact jane@example.com" },
		tags: { request_id: "abc12345" },
	} as Event);
	const json = JSON.stringify(event);
	expect(json).not.toContain("jane@example.com");
	expect(json).not.toContain("hunter2");
	expect(json).not.toContain("abc.def.ghi");
	expect(json).not.toContain("secret-code");
	expect(json).not.toContain("nfe-session");
	expect(event.user).toBeUndefined();
	expect(event.request).toEqual({
		method: "POST",
		url: "https://nfe-foot.com/fr/auth",
	});
	expect(event.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
		filename: "node_modules/@sentry/core/build/esm/index.js",
		vars: undefined,
	});
	expect(event.extra).toEqual({ note: "contact [email]" });
	expect(event.tags).toEqual({ request_id: "abc12345" });
});

test("the GlitchTip tracker sends release, environment, request id and alerts", async () => {
	const envelopes: string[] = [];
	const decoder = new TextDecoder();
	const tracker = createGlitchtipTracker(
		{ dsn, environment: "staging", release: "3f2a9c1" },
		{
			transport: (options) =>
				createTransport(options, async (request) => {
					envelopes.push(
						typeof request.body === "string"
							? request.body
							: decoder.decode(request.body),
					);
					return { statusCode: 200 };
				}),
		},
	);
	tracker.captureError(new Error("appwrite down for jane@example.com"), {
		module: "feed",
		requestId: "abc12345",
		path: "/fr/feed",
	});
	tracker.captureAlert("threshold_breached", { alert: "error_rate" });
	expect(await tracker.flush(2000)).toBe(true);
	const events = envelopes
		.flatMap((envelope) => envelope.split("\n"))
		.flatMap((line) => {
			try {
				const parsed = JSON.parse(line) as Event;
				return parsed.event_id ? [parsed] : [];
			} catch {
				return [];
			}
		});
	const failure = events.find((event) => event.exception);
	expect(failure?.release).toBe("3f2a9c1");
	expect(failure?.environment).toBe("staging");
	expect(failure?.tags).toMatchObject({
		request_id: "abc12345",
		module: "feed",
		path: "/fr/feed",
	});
	expect(JSON.stringify(failure)).not.toContain("jane@example.com");
	const alert = events.find((event) => event.message);
	expect(alert?.message).toBe("threshold_breached: error_rate");
	expect(alert?.level).toBe("warning");
	expect(alert?.tags).toMatchObject({ alert: "threshold_breached" });
});

test("the browser SDK is never loaded without a public DSN", () => {
	expect(startClientErrorTracking(undefined)).toBeUndefined();
});

test("the CSP lets the browser reach the GlitchTip host only when a DSN is set", () => {
	expect(glitchtipOrigins(undefined)).toEqual([]);
	expect(glitchtipOrigins("not a dsn")).toEqual([]);
	const reportOrigins = glitchtipOrigins(dsn);
	expect(reportOrigins).toEqual(["https://glitchtip.example.com"]);
	const csp = contentSecurityPolicy("n", {
		https: true,
		mediaOrigins: [],
		reportOrigins,
	});
	expect(csp).toContain("https://glitchtip.example.com");
	expect(
		contentSecurityPolicy("n", { https: true, mediaOrigins: [] }),
	).not.toContain("glitchtip");
});
