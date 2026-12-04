import { expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	clientForbiddenEnvNames,
	googleRuntimeEnv,
	requiredRuntimeEnv,
	validateRuntimeEnv,
} from "../server/env";
import { createAppwriteProbe, readinessResponse } from "../server/health";
import { canonicalRedirect, publicRequestUrl } from "../server/proxy";
import {
	applySecurityHeaders,
	contentSecurityPolicy,
	createCspNonce,
	cspNonceHeader,
	mediaOriginsFrom,
	withCspNonce,
} from "../server/security";
import {
	serveStatic,
	staticCacheControl,
	staticFilePath,
} from "../server/static";
import { cspNonceHeader as routerNonceHeader } from "../src/lib/csp-nonce";

const secret = (name: string) => `value-of-${name.toLowerCase()}-9f3a`;
function completeEnv(): Record<string, string> {
	const env: Record<string, string> = {};
	for (const name of requiredRuntimeEnv) env[name] = secret(name);
	Object.assign(env, {
		NODE_ENV: "production",
		START_APP_ORIGIN: "https://nfe-foot.example",
		START_APPWRITE_ENDPOINT: "https://appwrite.nfe-foot.example/v1",
		B2_REGION: "eu-central-003",
		B2_ENDPOINT: "https://s3.eu-central-003.backblazeb2.com",
		START_MEDIA_PREFIX: "media/",
	});
	return env;
}

test("a complete production environment yields a bound configuration", () => {
	const result = validateRuntimeEnv({ ...completeEnv(), PORT: "8080" });
	expect(result.ok).toBe(true);
	if (!result.ok) throw new Error(result.message);
	expect(result.config.port).toBe(8080);
	expect(result.config.host).toBe("0.0.0.0");
	expect(result.config.origin.origin).toBe("https://nfe-foot.example");
	expect(result.config.appwriteEndpoint).toBe(
		"https://appwrite.nfe-foot.example/v1",
	);
	expect(result.config.trustProxy).toBe(true);
	expect(validateRuntimeEnv(completeEnv()).ok && 3000).toBe(3000);
});

test("missing variables are listed by name and values never leak", () => {
	const {
		START_APPWRITE_SESSION_KEY: _session,
		B2_APPLICATION_KEY: _b2,
		...env
	} = completeEnv();
	env.START_APPWRITE_FEED_READER_KEY = "";
	const result = validateRuntimeEnv(env);
	expect(result.ok).toBe(false);
	if (result.ok) throw new Error("expected failure");
	expect(result.problems.missing).toEqual([
		"START_APPWRITE_SESSION_KEY",
		"START_APPWRITE_FEED_READER_KEY",
		"B2_APPLICATION_KEY",
	]);
	expect(result.message).toContain("missing: START_APPWRITE_SESSION_KEY");
	for (const name of requiredRuntimeEnv)
		expect(result.message).not.toContain(secret(name));
});

test("the rate-limit Redis is required even with Google disabled", () => {
	const { START_OAUTH_REDIS_URL: _redis, ...env } = completeEnv();
	const result = validateRuntimeEnv({ ...env, START_GOOGLE_ENABLED: "false" });
	expect(result.ok).toBe(false);
	if (result.ok) throw new Error("expected failure");
	expect(result.problems.missing).toEqual(["START_OAUTH_REDIS_URL"]);
	expect(result.message).toContain("missing: START_OAUTH_REDIS_URL");
});

test("invalid shapes, shared keys and local switches are refused", () => {
	const env = completeEnv();
	env.START_APP_ORIGIN = "http://nfe-foot.example/app";
	env.B2_ENDPOINT = "https://s3.us-west-004.backblazeb2.com";
	env.START_MEDIA_PREFIX = "media";
	env.PORT = "70000";
	env.START_APPWRITE_MEDIA_WRITER_KEY = secret(
		"START_APPWRITE_MEDIA_READER_KEY",
	);
	env.START_LOCAL_RUNTIME = "1";
	env.START_AUTH_ALLOW_HTTP_LOOPBACK = "true";
	env.START_FEED_TRACE = "1";
	const result = validateRuntimeEnv(env);
	expect(result.ok).toBe(false);
	if (result.ok) throw new Error("expected failure");
	expect(result.problems.invalid.join("\n")).toContain("START_APP_ORIGIN");
	expect(result.problems.invalid.join("\n")).toContain("B2_ENDPOINT");
	expect(result.problems.invalid.join("\n")).toContain("START_MEDIA_PREFIX");
	expect(result.problems.invalid.join("\n")).toContain("PORT");
	expect(result.problems.invalid.join("\n")).toContain(
		"START_APPWRITE_MEDIA_WRITER_KEY (same value as START_APPWRITE_MEDIA_READER_KEY)",
	);
	expect(result.problems.forbidden).toEqual([
		"START_LOCAL_RUNTIME",
		"START_FEED_TRACE",
		"START_AUTH_ALLOW_HTTP_LOOPBACK",
	]);
	expect(result.message).not.toContain(
		secret("START_APPWRITE_MEDIA_READER_KEY"),
	);
});

test("Google OAuth variables become required only when enabled", () => {
	expect(
		validateRuntimeEnv({ ...completeEnv(), START_GOOGLE_ENABLED: "false" }).ok,
	).toBe(true);
	const result = validateRuntimeEnv({
		...completeEnv(),
		START_GOOGLE_ENABLED: "true",
	});
	expect(result.ok).toBe(false);
	if (result.ok) throw new Error("expected failure");
	expect(result.problems.missing).toEqual([...googleRuntimeEnv]);
	expect(googleRuntimeEnv).toContain("START_OAUTH_PROVISIONER_KEY");
	expect(googleRuntimeEnv).not.toContain("START_OAUTH_REGISTRY_PATH" as never);
});

test("the OAuth keys must differ from each other and from every Appwrite key", () => {
	const google = {
		START_GOOGLE_ENABLED: "true",
		START_GOOGLE_CLIENT_ID: "client",
		START_GOOGLE_CLIENT_SECRET: secret("START_GOOGLE_CLIENT_SECRET"),
		START_OAUTH_BROKER_KEY: secret("START_OAUTH_BROKER_KEY"),
		START_OAUTH_PROVISIONER_KEY: secret("START_OAUTH_PROVISIONER_KEY"),
		START_OAUTH_REDIS_URL: "redis://redis:6379",
	};
	expect(validateRuntimeEnv({ ...completeEnv(), ...google }).ok).toBe(true);
	for (const other of [
		"START_OAUTH_BROKER_KEY",
		"START_APPWRITE_SESSION_KEY",
		"START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY",
	]) {
		const result = validateRuntimeEnv({
			...completeEnv(),
			...google,
			START_OAUTH_PROVISIONER_KEY: other.startsWith("START_OAUTH")
				? google.START_OAUTH_BROKER_KEY
				: secret(other),
		});
		expect(result.ok).toBe(false);
		if (result.ok) throw new Error("expected failure");
		expect(result.problems.invalid.join("\n")).toContain(
			`START_OAUTH_PROVISIONER_KEY (same value as ${other})`,
		);
		expect(result.message).not.toContain(secret(other));
	}
});

test("client scan covers every server-only runtime variable name", () => {
	for (const name of [...requiredRuntimeEnv, ...googleRuntimeEnv])
		expect(clientForbiddenEnvNames).toContain(name);
});

test("forwarded scheme and host are honoured only from a trusted proxy", () => {
	const request = new Request("http://10.0.0.5:3000/fr/feed?page=2", {
		headers: {
			"x-forwarded-proto": "https, http",
			"x-forwarded-host": "www.nfe-foot.example",
		},
	});
	expect(publicRequestUrl(request, true).href).toBe(
		"https://www.nfe-foot.example/fr/feed?page=2",
	);
	expect(publicRequestUrl(request, false).href).toBe(
		"http://10.0.0.5:3000/fr/feed?page=2",
	);
	const hostile = new Request("http://10.0.0.5:3000/", {
		headers: { "x-forwarded-proto": "javascript", "x-forwarded-host": "a b" },
	});
	expect(publicRequestUrl(hostile, true).href).toBe("http://10.0.0.5:3000/");
});

test("alias hosts redirect to the canonical origin; health paths stay local", () => {
	const canonical = new URL("https://nfe-foot.example");
	const redirect = canonicalRedirect(
		new URL("https://www.nfe-foot.example/fr/about?x=1"),
		canonical,
		"GET",
	);
	expect(redirect?.status).toBe(308);
	expect(redirect?.headers.get("location")).toBe(
		"https://nfe-foot.example/fr/about?x=1",
	);
	expect(
		canonicalRedirect(new URL("https://nfe-foot.example/fr"), canonical, "GET"),
	).toBeUndefined();
	expect(
		canonicalRedirect(
			new URL("https://www.nfe-foot.example/_serverFn/x"),
			canonical,
			"POST",
		)?.status,
	).toBe(421);
});

test("hashed assets are immutable, other files revalidate, dotfiles never resolve", async () => {
	expect(staticCacheControl("/assets/app-Ab12Cd.js")).toBe(
		"public, max-age=31536000, immutable",
	);
	expect(staticCacheControl("/logo.svg")).toBe(
		"public, max-age=3600, must-revalidate",
	);
	const root = await mkdtemp(join(tmpdir(), "nfe-static-"));
	await writeFile(join(root, ".gitignore"), "sw.js\n");
	await writeFile(join(root, "logo.svg"), "<svg/>");
	expect(staticFilePath(root, "/.gitignore")).toBeUndefined();
	expect(staticFilePath(root, "/../etc/passwd")).toBeUndefined();
	expect(staticFilePath(root, "/logo.svg")).toBe(join(root, "logo.svg"));
	const get = await serveStatic(
		root,
		new Request("http://h/logo.svg"),
		"/logo.svg",
	);
	expect(get?.status).toBe(200);
	expect(get?.headers.get("cache-control")).toBe(
		"public, max-age=3600, must-revalidate",
	);
	expect(await get?.text()).toBe("<svg/>");
	const head = await serveStatic(
		root,
		new Request("http://h/logo.svg", { method: "HEAD" }),
		"/logo.svg",
	);
	expect(head?.headers.get("content-length")).toBe("6");
	expect(await head?.text()).toBe("");
	expect(
		await serveStatic(
			root,
			new Request("http://h/logo.svg", { method: "POST" }),
			"/logo.svg",
		),
	).toBeUndefined();
	expect(
		await serveStatic(root, new Request("http://h/missing"), "/missing"),
	).toBeUndefined();
});

test("readiness probes the keyless Appwrite version route, caches and times out", async () => {
	const calls: string[] = [];
	let clock = 1000;
	let status = 200;
	const ready = createAppwriteProbe("https://appwrite.example/v1", {
		cacheMs: 5000,
		timeoutMs: 50,
		now: () => clock,
		fetch: (async (input: string | URL | Request) => {
			calls.push(String(input));
			if (status === 0) await Bun.sleep(200);
			return new Response("{}", { status });
		}) as typeof fetch,
	});
	expect(await ready()).toBe(true);
	expect(await ready()).toBe(true);
	expect(calls).toEqual(["https://appwrite.example/v1/health/version"]);
	clock += 6000;
	status = 503;
	expect(await ready()).toBe(false);
	clock += 6000;
	status = 0;
	expect(await ready()).toBe(false);
	expect(calls.length).toBe(3);
	const response = readinessResponse(false, false);
	expect(response.status).toBe(503);
	expect(await response.json()).toEqual({
		status: "unavailable",
		checks: { appwrite: "unavailable" },
	});
	expect(readinessResponse(false, true).status).toBe(200);
	expect(readinessResponse(true, true).status).toBe(503);
});

const security = {
	https: true,
	mediaOrigins: mediaOriginsFrom("https://s3.eu-central-003.backblazeb2.com"),
};

test("every response carries the baseline security headers", async () => {
	const nonce = createCspNonce();
	const json = applySecurityHeaders(
		Response.json({ ok: true }, { status: 201 }),
		nonce,
		security,
	);
	expect(json.status).toBe(201);
	expect(await json.json()).toEqual({ ok: true });
	expect(json.headers.get("x-content-type-options")).toBe("nosniff");
	expect(json.headers.get("x-frame-options")).toBe("DENY");
	expect(json.headers.get("referrer-policy")).toBe(
		"strict-origin-when-cross-origin",
	);
	expect(json.headers.get("permissions-policy")).toBe(
		"camera=(), microphone=(), geolocation=(), payment=(), usb=()",
	);
	expect(json.headers.get("strict-transport-security")).toBe(
		"max-age=63072000",
	);
	expect(json.headers.get("content-security-policy")).toBeNull();
	const redirect = applySecurityHeaders(
		new Response(null, {
			status: 307,
			headers: {
				Location: "https://b2.example/x",
				"Referrer-Policy": "no-referrer",
			},
		}),
		nonce,
		security,
	);
	expect(redirect.headers.get("referrer-policy")).toBe("no-referrer");
	expect(redirect.headers.get("location")).toBe("https://b2.example/x");
	const local = applySecurityHeaders(
		Response.redirect("http://127.0.0.1/fr", 308),
		nonce,
		{ https: false, mediaOrigins: [] },
	);
	expect(local.headers.get("strict-transport-security")).toBeNull();
	expect(local.headers.get("x-frame-options")).toBe("DENY");
});

test("HTML responses carry a nonce CSP that forbids framing", () => {
	const nonce = createCspNonce();
	expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
	expect(createCspNonce()).not.toBe(nonce);
	const html = applySecurityHeaders(
		new Response("<p>x</p>", {
			headers: { "Content-Type": "text/html; charset=utf-8" },
		}),
		nonce,
		security,
	);
	const csp = html.headers.get("content-security-policy") ?? "";
	const directives = Object.fromEntries(
		csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]),
	);
	expect(directives["script-src"]).toEqual([
		"'self'",
		`'nonce-${nonce}'`,
		"'wasm-unsafe-eval'",
		"https://umami.msadawaheri.fr",
	]);
	expect(directives["script-src"]).not.toContain("'unsafe-inline'");
	expect(directives["script-src"]).not.toContain("'unsafe-eval'");
	expect(directives["frame-ancestors"]).toEqual(["'none'"]);
	expect(directives["object-src"]).toEqual(["'none'"]);
	expect(directives["base-uri"]).toEqual(["'none'"]);
	for (const name of ["img-src", "media-src", "connect-src"])
		expect(directives[name]).toContain(
			"https://s3.eu-central-003.backblazeb2.com",
		);
	expect(directives["connect-src"]).toContain("https://umami.msadawaheri.fr");
	expect(directives["form-action"]).toContain("https://accounts.google.com");
	expect(directives["upgrade-insecure-requests"]).toEqual([]);
	expect(
		contentSecurityPolicy(nonce, { https: false, mediaOrigins: [] }),
	).not.toContain("upgrade-insecure-requests");
	expect(mediaOriginsFrom("not a url")).toEqual([]);
	expect(mediaOriginsFrom("javascript:alert(1)")).toEqual([]);
});

test("the server always overwrites a client-supplied nonce header", () => {
	expect(routerNonceHeader).toBe(cspNonceHeader);
	const forged = new Request("http://h/fr", {
		headers: { [cspNonceHeader]: "attacker", cookie: "a=b" },
	});
	const request = withCspNonce(forged, "server-nonce");
	expect(request.headers.get(cspNonceHeader)).toBe("server-nonce");
	expect(request.headers.get("cookie")).toBe("a=b");
});
