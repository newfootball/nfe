// Production entry for the built Start app (Refs #64). Listens on HOST:PORT for
// the container network; TLS, domains and routing belong to the Traefik proxy.
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { consumerStopMs, isInternalPath, startConsumer } from "./consumer";
import { validateRuntimeEnv } from "./env";
import {
	errorTracker,
	errorTrackingConfig,
	glitchtipOrigins,
	installErrorTracker,
	trackAlert,
	trackError,
} from "./error-tracking";
import { takeBoundaryFailures } from "./failures";
import {
	createAppwriteProbe,
	livenessResponse,
	readinessResponse,
} from "./health";
import { canonicalRedirect, publicRequestUrl } from "./proxy";
import {
	decodePath,
	forwardRequest,
	newRequestId,
	withRequestId,
} from "./request";
import {
	applySecurityHeaders,
	createCspNonce,
	mediaOriginsFrom,
	type SecurityOptions,
	withCspNonce,
} from "./security";
import { installGracefulShutdown, shutdownDeadlineMs } from "./shutdown";
import { serveStatic } from "./static";
import {
	breachedThresholds,
	clientErrorSource,
	createKeyedRateLimit,
	createRateLimit,
	createRequestMetrics,
	jsonLine,
	logPath,
	maxClientErrorBytes,
	outboxThresholds,
	parseClientError,
	readResources,
} from "./telemetry";

const log = (event: string) =>
	process.stdout.write(`${new Date().toISOString()} start ${event}\n`);
// Alerts that need a human also go to GlitchTip when a DSN is configured.
// Pending GlitchTip events get what is left of the shutdown deadline after the consumer.
const errorFlushMs = shutdownDeadlineMs - consumerStopMs - 500;
const alertEvents = new Set(["threshold_breached", "consumer_failed"]);
const emit = (event: string, fields: Record<string, unknown>) => {
	process.stdout.write(jsonLine(event, fields));
	if (alertEvents.has(event)) trackAlert(event, fields);
};

const validated = validateRuntimeEnv(process.env);
if (!validated.ok) {
	process.stderr.write(`${validated.message}\n`);
	process.exit(1);
}
const config = validated.config;
const tracking = errorTrackingConfig(process.env);
if (tracking) {
	const { createGlitchtipTracker } = await import("./glitchtip");
	installErrorTracker(createGlitchtipTracker(tracking));
}
const consumerToken = randomBytes(32).toString("base64url");
process.env.START_INTERNAL_CONSUMER_TOKEN = consumerToken;
const clientRoot = resolve(import.meta.dir, "../dist/client");
const handler = await import("../dist/server/server.js")
	.then(
		(module) =>
			module.default as {
				fetch(request: Request): Promise<Response> | Response;
			},
	)
	.catch(() => {
		process.stderr.write("Build output missing: run `bun run build` first.\n");
		process.exit(1);
	});
const appwriteReady = createAppwriteProbe(config.appwriteEndpoint);
const metrics = createRequestMetrics();
const clientErrorBudget = createRateLimit(60, 60_000);
const clientErrorPerSource = createKeyedRateLimit(10, 60_000);
let clientErrorsDropped = 0;
const metricsIntervalMs = 60_000;
const clientErrorPath = "/_diag/client-error";
const noStore = { "Cache-Control": "no-store" };
const security: SecurityOptions = {
	https: config.origin.protocol === "https:",
	mediaOrigins: mediaOriginsFrom(process.env.B2_ENDPOINT),
	reportOrigins: glitchtipOrigins(process.env.VITE_GLITCHTIP_DSN),
};

async function clientError(request: Request) {
	if (request.method !== "POST")
		return new Response(null, { status: 405, headers: noStore });
	const length = Number(request.headers.get("content-length"));
	if (!Number.isInteger(length) || length <= 0 || length > maxClientErrorBytes)
		return new Response(null, { status: 413, headers: noStore });
	const body = await request.text().catch(() => "");
	const report = parseClientError(
		body,
		request.headers.get("origin"),
		request.headers.get("sec-fetch-site"),
		config.origin.origin,
	);
	if (!report) return new Response(null, { status: 403, headers: noStore });
	const source = clientErrorSource(request.headers, config.trustProxy);
	if (clientErrorPerSource(source) && clientErrorBudget())
		emit("client_error", report);
	else clientErrorsDropped += 1;
	return new Response(null, { status: 204, headers: noStore });
}

async function route(
	request: Request,
	url: URL,
	requestId: string,
	nonce: string,
) {
	if (shutdown.isDraining())
		return new Response("Unavailable", {
			status: 503,
			headers: { Connection: "close", ...noStore },
		});
	const redirect = canonicalRedirect(url, config.origin, request.method);
	if (redirect) return redirect;
	if (url.pathname === clientErrorPath) return clientError(request);
	const pathname = decodePath(url.pathname);
	if (pathname === undefined)
		return new Response("Bad Request", { status: 400, headers: noStore });
	if (isInternalPath(pathname))
		return new Response("Not Found", { status: 404, headers: noStore });
	const file = await serveStatic(clientRoot, request, pathname);
	if (file) return file;
	try {
		return await handler.fetch(
			withCspNonce(forwardRequest(request, url, requestId), nonce),
		);
	} catch (error) {
		// Never serialize the error: it may carry upstream bodies or credentials.
		emit("request_failed", {
			id: requestId,
			method: request.method,
			path: logPath(url.pathname),
			error: error instanceof Error ? error.name : typeof error,
		});
		trackError(error, { module: "server", requestId, path: url.pathname });
		return new Response("Internal Server Error", {
			status: 500,
			headers: noStore,
		});
	}
}

async function serve(request: Request, nonce: string) {
	const url = publicRequestUrl(request, config.trustProxy);
	const requestId = newRequestId();
	if (url.pathname === "/healthz")
		return withRequestId(livenessResponse(shutdown.isDraining()), requestId);
	if (url.pathname === "/readyz")
		return withRequestId(
			readinessResponse(shutdown.isDraining(), await appwriteReady()),
			requestId,
		);
	const started = performance.now();
	metrics.begin();
	let status = 500;
	try {
		const response = await route(request, url, requestId, nonce);
		status = response.status;
		return withRequestId(response, requestId);
	} finally {
		const durationMs = Math.round(performance.now() - started);
		metrics.end(status, durationMs);
		if (!url.pathname.startsWith("/assets/"))
			emit("request", {
				id: requestId,
				method: request.method,
				path: logPath(url.pathname),
				status,
				ms: durationMs,
			});
	}
}

const server = Bun.serve({
	hostname: config.host,
	port: config.port,
	async fetch(request) {
		const nonce = createCspNonce();
		return applySecurityHeaders(await serve(request, nonce), nonce, security);
	},
	error(error) {
		trackError(error, { module: "server" });
		return applySecurityHeaders(
			new Response("Internal Server Error", { status: 500 }),
			createCspNonce(),
			security,
		);
	},
});
const shutdown = installGracefulShutdown(server, {
	deadlineMs: shutdownDeadlineMs,
	log,
	drain: async () => {
		await consumer.stop(consumerStopMs);
		await errorTracker()
			?.flush(errorFlushMs)
			.catch(() => false);
	},
});
const consumer = startConsumer({
	intervalMs: 5_000,
	emit,
	run: () =>
		handler.fetch(
			new Request(new URL("/internal/consume", config.origin), {
				method: "POST",
				headers: { "x-nfe-internal": consumerToken },
			}),
		),
});
const metricsTimer = setInterval(async () => {
	const window = metrics.flush(takeBoundaryFailures());
	const resources = await readResources();
	const outbox = consumer.outbox();
	emit("metrics", {
		...window,
		...resources,
		clientErrorsDropped,
		...(outbox && {
			notificationsPending: outbox.pending,
			notificationsFailed: outbox.failed,
		}),
	});
	clientErrorsDropped = 0;
	for (const alert of [
		...breachedThresholds(window, resources),
		...outboxThresholds(outbox),
	])
		emit("threshold_breached", { alert });
}, metricsIntervalMs);
metricsTimer.unref();
log(
	`listening host=${config.host} port=${config.port} origin=${config.origin.origin} appwrite=${new URL(config.appwriteEndpoint).host} trustProxy=${config.trustProxy} errorTracking=${tracking ? "on" : "off"}`,
);
