import { useEffect } from "react";
import { noPersonalData, scrubEvent } from "../../server/scrub";
import { publicEnv } from "./env-public";

// Browser side of GlitchTip reporting. The SDK chunk is fetched only when the
// public DSN was set at build time; without it every call here is a no-op.
type BrowserSdk = typeof import("@sentry/browser");
type Context = { boundary?: string };

export const requestIdMeta = "nfe-request-id";
const requestIdPattern = /^[A-Za-z0-9-]{1,64}$/;
let sdk: Promise<BrowserSdk | undefined> | undefined;

// The id of the request that served this document, rendered by the root shell.
export function documentRequestId() {
	if (typeof document === "undefined") return undefined;
	const value = document
		.querySelector<HTMLMetaElement>(`meta[name="${requestIdMeta}"]`)
		?.getAttribute("content");
	return value && requestIdPattern.test(value) ? value : undefined;
}

export function startClientErrorTracking(
	dsn: string | undefined = publicEnv.VITE_GLITCHTIP_DSN,
) {
	if (!dsn || typeof window === "undefined") return undefined;
	sdk ??= import("@sentry/browser")
		.then((Sentry) => {
			Sentry.init({
				dsn,
				environment: publicEnv.VITE_GLITCHTIP_ENVIRONMENT,
				release: publicEnv.VITE_RELEASE,
				dataCollection: noPersonalData,
				defaultIntegrations: false,
				maxBreadcrumbs: 0,
				sendClientReports: false,
				integrations: [
					Sentry.eventFiltersIntegration(),
					Sentry.functionToStringIntegration(),
					Sentry.browserApiErrorsIntegration(),
					Sentry.globalHandlersIntegration(),
					Sentry.linkedErrorsIntegration(),
					Sentry.dedupeIntegration(),
				],
				beforeSend: (event) => {
					event.request = { url: location.href };
					return scrubEvent(event);
				},
			});
			const requestId = documentRequestId();
			if (requestId) Sentry.setTag("request_id", requestId);
			return Sentry;
		})
		.catch(() => undefined);
	return sdk;
}

export function reportClientError(error: unknown, context: Context = {}) {
	void startClientErrorTracking()?.then((Sentry) => {
		Sentry?.withScope((scope) => {
			if (context.boundary) scope.setTag("boundary", context.boundary);
			Sentry.captureException(error);
		});
	});
}

// Error boundaries report the error they render, once per error.
export function useReportError(error: unknown, boundary: string) {
	useEffect(() => {
		if (error !== undefined) reportClientError(error, { boundary });
	}, [error, boundary]);
}
