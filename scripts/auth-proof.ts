import { chmod, mkdir } from "node:fs/promises";
import { Client, TablesDB } from "node-appwrite";
import { bootstrap } from "./auth-bootstrap";
import { suiteOrigin, suitePort } from "./e2e-suites";
import { localStacks } from "./local-stacks";
import { provisionRuntimeSchemas, runtimeEnv } from "./synthetic-runtime";

const { endpoint, state } = localStacks.auth;

const databaseId = "auth-proof";
const credentials = await bootstrap();
if (
	!credentials.schemaKey ||
	!credentials.lifecycleKey ||
	!credentials.readerKey
)
	throw new Error("Stale auth credentials: run auth:down, then auth:up.");
await provisionRuntimeSchemas(
	new TablesDB(
		new Client()
			.setEndpoint(endpoint)
			.setProject(credentials.project)
			.setKey(credentials.schemaKey),
	),
	databaseId,
);
const env = {
	...process.env,
	START_APP_ORIGIN: suiteOrigin("auth"),
	START_APPWRITE_ENDPOINT: endpoint,
	START_APPWRITE_PROJECT: credentials.project,
	START_APPWRITE_SESSION_KEY: credentials.sessionKey,
	START_APPWRITE_DATABASE: databaseId,
	START_APPWRITE_FEED_READER_KEY: credentials.readerKey,
	...runtimeEnv(localStacks.auth, { accountKey: credentials.lifecycleKey }),
	START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
	PORT: String(suitePort("auth")),
	NODE_ENV: "production",
};
const log = `${state}/server.log`;
await Bun.write(log, "");
await chmod(log, 0o600);
const server = Bun.spawn(["bun", "server.ts"], {
	cwd: `${import.meta.dir}/..`,
	env,
	stdout: Bun.file(log),
	stderr: Bun.file(log),
});
let exit = 1;
try {
	for (let attempt = 0; attempt < 80; attempt++) {
		try {
			if ((await fetch(`${env.START_APP_ORIGIN}/fr`)).ok) break;
		} catch {}
		if (server.exitCode !== null)
			throw new Error("Synthetic server failed to start");
		await Bun.sleep(250);
	}
	const test = Bun.spawn(
		["bun", "x", "--no-install", "playwright", "test", "--project", "auth"],
		{ cwd: `${import.meta.dir}/..`, env, stdout: "pipe", stderr: "pipe" },
	);
	const [out, err, code] = await Promise.all([
		new Response(test.stdout).text(),
		new Response(test.stderr).text(),
		test.exited,
	]);
	await Bun.write(`${state}/test.log`, out + err);
	await chmod(`${state}/test.log`, 0o600);
	exit = code;
	// Redact fixture/key/session values before publishing diagnostics.
	let diagnostic = out + err;
	const fixture = Bun.file(`${state}/fixture.json`);
	const protectedValues: string[] = [
		credentials.proofKey,
		credentials.sessionKey,
		credentials.schemaKey,
		credentials.lifecycleKey,
		credentials.readerKey,
	];
	if (await fixture.exists())
		protectedValues.push(
			...Object.values(await fixture.json()).filter(
				(value): value is string =>
					typeof value === "string" && value.length > 20,
			),
		);
	for (const value of protectedValues)
		diagnostic = diagnostic.replaceAll(value, "[REDACTED]");
	process.stdout.write(diagnostic);
	const files: string[] = [];
	for await (const path of new Bun.Glob("**/*").scan({
		cwd: `${import.meta.dir}/../dist/client`,
		onlyFiles: true,
	}))
		files.push(`${import.meta.dir}/../dist/client/${path}`);
	files.push(log);
	for (const path of files) {
		const content = await Bun.file(path).text();
		if (protectedValues.some((value) => content.includes(value)))
			throw new Error("Sensitive-output scan failed");
	}
	await mkdir(`${import.meta.dir}/../evidence`, { recursive: true });
	await Bun.write(
		`${import.meta.dir}/../evidence/auth-synthetic.json`,
		JSON.stringify(
			{
				at: new Date().toISOString(),
				appwrite: "2.6.2",
				project: "nfe-auth-51",
				source: "synthetic only",
				testExit: code,
				sensitiveScan: { files: files.length, matches: 0 },
				productionGates: "not exercised",
			},
			null,
			"\t",
		) + "\n",
	);
} finally {
	server.kill();
	await server.exited;
}
process.exit(exit);
