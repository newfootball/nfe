// Sentry SDK wiring for GlitchTip. Loaded by the production entry only when
// START_GLITCHTIP_DSN is set. No default integration that reads requests,
// console output or outgoing URLs: events carry the error, its stack, release,
// environment, request id and module, then pass through `scrubEvent`.
import * as Sentry from "@sentry/bun";
import type {
	ErrorContext,
	ErrorTracker,
	ErrorTrackingConfig,
} from "./error-tracking";
import { safeRequestId } from "./failures";
import { logPath } from "./redact";
import { noPersonalData, scrubEvent } from "./scrub";

const alertLevels: Record<string, Sentry.SeverityLevel> = {
	threshold_breached: "warning",
	consumer_failed: "error",
};

function scalarFields(fields: Record<string, unknown>) {
	const result: Record<string, string | number | boolean> = {};
	for (const [key, value] of Object.entries(fields))
		if (["string", "number", "boolean"].includes(typeof value))
			result[key] = value as string | number | boolean;
	return result;
}

export function createGlitchtipTracker(
	config: ErrorTrackingConfig,
	options: Pick<Sentry.BunOptions, "transport"> = {},
): ErrorTracker {
	Sentry.initWithoutDefaultIntegrations({
		dsn: config.dsn,
		environment: config.environment,
		release: config.release,
		dataCollection: noPersonalData,
		maxBreadcrumbs: 0,
		sendClientReports: false,
		integrations: [
			Sentry.eventFiltersIntegration(),
			Sentry.functionToStringIntegration(),
			Sentry.linkedErrorsIntegration(),
			Sentry.dedupeIntegration(),
			Sentry.onUncaughtExceptionIntegration({
				exitEvenIfOtherHandlersAreRegistered: false,
			}),
			Sentry.onUnhandledRejectionIntegration({ mode: "warn" }),
		],
		beforeSend: (event) => scrubEvent(event),
		...options,
	});
	return {
		captureError(error: unknown, context: ErrorContext = {}) {
			Sentry.withScope((scope) => {
				const requestId = safeRequestId(context.requestId);
				if (requestId) scope.setTag("request_id", requestId);
				if (context.module) scope.setTag("module", context.module);
				if (context.path) scope.setTag("path", logPath(context.path));
				Sentry.captureException(error);
			});
		},
		captureAlert(event: string, fields: Record<string, unknown>) {
			Sentry.withScope((scope) => {
				scope.setTag("alert", event);
				const detail = scalarFields(fields);
				if (typeof detail.alert === "string")
					scope.setFingerprint([event, detail.alert]);
				else scope.setFingerprint([event]);
				scope.setContext("alert", detail);
				Sentry.captureMessage(
					typeof detail.alert === "string"
						? `${event}: ${detail.alert}`
						: event,
					alertLevels[event] ?? "warning",
				);
			});
		},
		flush: (timeoutMs: number) => Sentry.flush(timeoutMs),
	};
}
