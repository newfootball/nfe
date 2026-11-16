// GlitchTip (Sentry-compatible) reporting seam. The production entry installs a
// tracker on globalThis when START_GLITCHTIP_DSN is set; the built app bundle
// loads its own copy of this module, so it finds the tracker through the same
// global key and never imports the SDK itself. Without a DSN nothing is sent.
export type ErrorContext = {
	module?: string;
	requestId?: string;
	path?: string;
};

export type ErrorTracker = {
	captureError(error: unknown, context?: ErrorContext): void;
	captureAlert(event: string, fields: Record<string, unknown>): void;
	flush(timeoutMs: number): Promise<boolean>;
};

export type ErrorTrackingConfig = {
	dsn: string;
	environment: string;
	release?: string;
};

const trackerKey = Symbol.for("nfe.errorTracker");
const labelPattern = /^[A-Za-z0-9._@+-]{1,128}$/;

type Scope = typeof globalThis & { [trackerKey]?: ErrorTracker };

export function installErrorTracker(tracker: ErrorTracker | undefined) {
	(globalThis as Scope)[trackerKey] = tracker;
}

export function errorTracker() {
	return (globalThis as Scope)[trackerKey];
}

// Reporting must never break the caller: a tracker failure is swallowed.
export function trackError(error: unknown, context?: ErrorContext) {
	try {
		errorTracker()?.captureError(error, context);
	} catch {}
}

export function trackAlert(event: string, fields: Record<string, unknown>) {
	try {
		errorTracker()?.captureAlert(event, fields);
	} catch {}
}

type Env = Record<string, string | undefined>;

export function isGlitchtipDsn(value: string) {
	try {
		const url = new URL(value);
		return (
			(url.protocol === "https:" || url.protocol === "http:") &&
			!!url.username &&
			!url.password &&
			/^\/(?:.*\/)?\d+$/.test(url.pathname)
		);
	} catch {
		return false;
	}
}

// The browser DSN host must be allowed by the CSP `connect-src` so events reach it.
export function glitchtipOrigins(dsn: string | undefined) {
	const value = dsn?.trim();
	return value && isGlitchtipDsn(value) ? [new URL(value).origin] : [];
}

// Undefined when the DSN is unset: tracking stays off. A malformed value is
// reported by `validateRuntimeEnv`, so it never reaches this point at boot.
export function errorTrackingConfig(env: Env): ErrorTrackingConfig | undefined {
	const dsn = env.START_GLITCHTIP_DSN?.trim();
	if (!dsn || !isGlitchtipDsn(dsn)) return undefined;
	const environment = env.START_GLITCHTIP_ENVIRONMENT?.trim();
	const release = env.START_RELEASE?.trim();
	return {
		dsn,
		environment:
			environment && labelPattern.test(environment)
				? environment
				: "production",
		...(release && labelPattern.test(release) ? { release } : {}),
	};
}

export function isTrackingLabel(value: string) {
	return labelPattern.test(value);
}
