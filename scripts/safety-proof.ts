import { chmod, mkdir, open, rm } from "node:fs/promises";
import { suiteOrigin, suitePort } from "./e2e-suites";
import { localStacks } from "./local-stacks";
import { assertSynthetic } from "./safety-bootstrap";
import { collectDiagnostics } from "./safety-diagnostics";
import { databaseId, fixtures } from "./safety-fixtures";
import { runtimeEnv } from "./synthetic-runtime";

assertSynthetic();
const { endpoint, state } = localStacks.safety;
const { c, fixture } = await fixtures();
const consumerToken = `${crypto.randomUUID()}${crypto.randomUUID()}`;
const store = `${state}/s3-store.json`;
await rm(store, { force: true });
const diagnostics = `${import.meta.dir}/../evidence/safety-failure`;
await rm(diagnostics, { recursive: true, force: true });
const env: Record<string, string> = {
	PATH: process.env.PATH ?? "/usr/bin:/bin",
	HOME: process.env.HOME ?? "",
	NODE_ENV: "production",
	PORT: String(suitePort("safety")),
	NFE_SAFETY_SYNTHETIC: "1",
	NFE_SAFETY_S3_STORE: store,
	NFE_SAFETY_CONSUMER_TOKEN: consumerToken,
	START_INTERNAL_CONSUMER_TOKEN: consumerToken,
	START_APP_ORIGIN: suiteOrigin("safety"),
	START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
	START_APPWRITE_ENDPOINT: endpoint,
	START_APPWRITE_PROJECT: c.project,
	START_APPWRITE_DATABASE: databaseId,
	START_APPWRITE_SESSION_KEY: c.sessionKey,
	START_APPWRITE_FEED_READER_KEY: c.readerKey,
	START_APPWRITE_MEDIA_READER_KEY: c.readerKey,
	START_APPWRITE_MODERATION_READER_KEY: c.readerKey,
	START_APPWRITE_PROFILE_WRITER_KEY: c.writerKey,
	START_APPWRITE_POST_TEXT_WRITER_KEY: c.writerKey,
	START_APPWRITE_INTERACTION_WRITER_KEY: c.writerKey,
	START_APPWRITE_MODERATION_WRITER_KEY: c.writerKey,
	START_APPWRITE_MEDIA_WRITER_KEY: c.mediaKey,
	START_APPWRITE_FOLLOW_WRITER_KEY: c.followKey,
	START_APPWRITE_LIFECYCLE_WRITER_KEY: c.lifecycleKey,
	...runtimeEnv(localStacks.safety, {
		accountKey: c.accountKey,
		notificationKey: c.notificationKey,
		messagingWriterKey: c.messagingKey,
	}),
	// Synthetic object store only: the preload replaces every B2 call.
	B2_APPLICATION_KEY_ID: "synthetic-no-b2-access",
	B2_APPLICATION_KEY: "synthetic-no-b2-secret",
	B2_BUCKET_NAME: "synthetic",
	B2_REGION: "us-west-004",
	B2_ENDPOINT: "https://s3.us-west-004.backblazeb2.com",
	START_MEDIA_PREFIX: "safety-proof/",
};
if (process.env.PLAYWRIGHT_CHANNEL)
	env.PLAYWRIGHT_CHANNEL = process.env.PLAYWRIGHT_CHANNEL;
if (process.env.CI) env.CI = process.env.CI;
const secrets = [
	consumerToken,
	c.proofKey,
	c.sessionKey,
	c.readerKey,
	c.writerKey,
	c.mediaKey,
	c.followKey,
	c.messagingKey,
	c.notificationKey,
	c.lifecycleKey,
	c.accountKey,
	...fixture.actors.flatMap((a) => [a.secret, a.password]),
];
const log = `${state}/server.log`;
await Bun.write(log, "");
await chmod(log, 0o600);
const logFile = await open(log, "a");
const server = Bun.spawn(
	[
		"bun",
		"--preload",
		"./scripts/safety-s3-preload.ts",
		"--preload",
		"./scripts/safety-request-log.ts",
		"server.ts",
	],
	{
		cwd: `${import.meta.dir}/..`,
		env,
		stdout: logFile.fd,
		stderr: logFile.fd,
	},
);
try {
	let ready = false;
	for (let attempt = 0; attempt < 80; attempt++) {
		try {
			if ((await fetch(`${env.START_APP_ORIGIN}/fr`)).ok) {
				ready = true;
				break;
			}
		} catch {}
		if (server.exitCode !== null) throw new Error("Safety proof server exited");
		await Bun.sleep(250);
	}
	if (!ready) throw new Error("Safety proof server not ready");
	const p = Bun.spawn(
		["bun", "x", "--no-install", "playwright", "test", "--project", "safety"],
		{ cwd: `${import.meta.dir}/..`, env, stdout: "pipe", stderr: "pipe" },
	);
	const [out, err, exit] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
		p.exited,
	]);
	let diagnostic = out + err;
	for (const secret of secrets)
		diagnostic = diagnostic.replaceAll(secret, "[REDACTED]");
	process.stdout.write(diagnostic);
	if (exit) {
		const traces = await collectDiagnostics({
			results: `${import.meta.dir}/../test-results`,
			log,
			output: diagnostics,
			secrets,
		});
		console.log(
			`Safety diagnostics: ${traces} trace(s), server ${server.exitCode === null ? "running" : `exited (${server.exitCode})`}`,
		);
	}
	let scanned = 0;
	for await (const path of new Bun.Glob("**/*.js").scan({
		cwd: `${import.meta.dir}/../dist/client`,
		absolute: true,
	})) {
		const content = await Bun.file(path).text();
		if (secrets.some((s) => content.includes(s)))
			throw new Error("Safety sensitive bundle scan failed");
		scanned++;
	}
	const logContent = await Bun.file(log).text();
	if (secrets.some((s) => logContent.includes(s)))
		throw new Error("Safety server log contains secret");
	await mkdir(`${import.meta.dir}/../evidence`, { recursive: true });
	await Bun.write(
		`${import.meta.dir}/../evidence/safety-synthetic.json`,
		`${JSON.stringify(
			{
				at: new Date().toISOString(),
				appwrite: "2.6.2",
				source: "synthetic only",
				testExit: exit,
				databaseId,
				sensitiveScan: { files: scanned, matches: 0 },
				limitations: [
					"B2 object storage replaced by a local versioned store in the server preload",
				],
			},
			null,
			2,
		)}\n`,
	);
	if (exit) throw new Error(`Safety browser/RPC proof failed (${exit})`);
} finally {
	server.kill();
	await server.exited;
	await logFile.close();
}
