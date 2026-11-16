import { resolve } from "node:path";
import handler from "./dist/server/server.js";
import { localHealth } from "./scripts/local-runtime-health";
import {
	applySecurityHeaders,
	createCspNonce,
	mediaOriginsFrom,
	withCspNonce,
} from "./server/security";
import { installGracefulShutdown } from "./server/shutdown";
import { serveStatic } from "./server/static";

// Local built-app runner only; production uses server/production.ts.
const clientRoot = resolve(import.meta.dir, "dist/client");
const security = {
	https: false,
	mediaOrigins: mediaOriginsFrom(process.env.B2_ENDPOINT),
};
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.PORT ?? 3501),
	async fetch(request) {
		const nonce = createCspNonce();
		return applySecurityHeaders(await serve(request, nonce), nonce, security);
	},
});
async function serve(request: Request, nonce: string) {
	const pathname = decodeURIComponent(new URL(request.url).pathname);
	const health = await localHealth(pathname, shutdown.isDraining());
	if (health) return health;
	if (shutdown.isDraining())
		return new Response("Unavailable", { status: 503 });
	return (
		(await serveStatic(clientRoot, request, pathname)) ??
		handler.fetch(withCspNonce(request, nonce))
	);
}
const shutdown = installGracefulShutdown(server, { deadlineMs: 10_000 });
