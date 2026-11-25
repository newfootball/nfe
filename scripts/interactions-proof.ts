import { chmod, mkdir } from "node:fs/promises";
import { suiteOrigin, suitePort } from "./e2e-suites";
import { databaseId, fixtures } from "./interactions-fixtures";
import { proofProxy } from "./interactions-proxy";
import { localStacks } from "./local-stacks";

const { endpoint, state, authStatePort } = localStacks.interactions;

const { c, fixture } = await fixtures();
const proxy = proofProxy(endpoint, c.writerKey);
const env = {
	...process.env,
	START_APP_ORIGIN: suiteOrigin("interactions"),
	START_APPWRITE_ENDPOINT: proxy.endpoint,
	NFE_INTERACTION_PROXY_CONTROL: proxy.control,
	NFE_INTERACTION_PROXY_TOKEN: proxy.token,
	START_APPWRITE_PROJECT: c.project,
	START_APPWRITE_SESSION_KEY: c.sessionKey,
	START_APPWRITE_PROFILE_WRITER_KEY: c.writerKey,
	START_APPWRITE_INTERACTION_WRITER_KEY: c.writerKey,
	START_APPWRITE_FEED_READER_KEY: c.readerKey,
	START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: c.accountKey,
	START_APPWRITE_NOTIFICATION_WRITER_KEY: c.notificationKey,
	START_APPWRITE_MESSAGING_WRITER_KEY: c.messagingWriterKey,
	START_APPWRITE_DATABASE: databaseId,
	START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
	START_OAUTH_REDIS_URL: `redis://127.0.0.1:${authStatePort}`,
	PORT: String(suitePort("interactions")),
	NODE_ENV: "production",
};
const secrets = [
	proxy.token,
	c.proofKey,
	c.writerKey,
	c.sessionKey,
	c.readerKey,
	c.accountKey,
	c.notificationKey,
	c.messagingWriterKey,
	...fixture.actors.flatMap((a: { secret: string; password: string }) => [
		a.secret,
		a.password,
	]),
];
const log = `${state}/server.log`;
await Bun.write(log, "");
await chmod(log, 0o600);
const server = Bun.spawn(["bun", "server.ts"], {
	cwd: `${import.meta.dir}/..`,
	env,
	stdout: Bun.file(log),
	stderr: Bun.file(log),
});
try {
	let ready = false;
	for (let attempt = 0; attempt < 80; attempt++) {
		try {
			if ((await fetch(`${env.START_APP_ORIGIN}/fr`)).ok) {
				ready = true;
				break;
			}
		} catch {}
		if (server.exitCode !== null)
			throw new Error("Interactions proof server exited");
		await Bun.sleep(250);
	}
	if (!ready) throw new Error("Interactions proof server not ready");
	const p = Bun.spawn(
		[
			"bun",
			"x",
			"--no-install",
			"playwright",
			"test",
			"--project",
			"interactions",
		],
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
	let scanned = 0;
	for await (const path of new Bun.Glob("**/*.js").scan({
		cwd: `${import.meta.dir}/../dist/client`,
		absolute: true,
	})) {
		const content = await Bun.file(path).text();
		if (
			content.includes("START_APPWRITE_INTERACTION_WRITER_KEY") ||
			secrets.some((s) => content.includes(s))
		)
			throw new Error("Interactions sensitive bundle scan failed");
		scanned++;
	}
	if (secrets.some((s) => diagnostic.includes(s)))
		throw new Error("Proof diagnostics contain secret");
	const logContent = await Bun.file(log).text();
	if (secrets.some((s) => logContent.includes(s)))
		throw new Error("Interactions server log contains secret");
	await mkdir(`${import.meta.dir}/../evidence`, { recursive: true });
	await Bun.write(
		`${import.meta.dir}/../evidence/interactions-synthetic.json`,
		`${JSON.stringify({ at: new Date().toISOString(), appwrite: "2.6.2", source: "synthetic only", testExit: exit, databaseId, sensitiveScan: { files: scanned, matches: 0 }, buildSha256: new Bun.CryptoHasher("sha256").update(await Bun.file(`${import.meta.dir}/../dist/server/server.js`).arrayBuffer()).digest("hex"), limitations: ["Post interactions slice #57 only", "No durable notification delivery; contract only", "No full lifecycle56, real import or production acceptance"] }, null, 2)}\n`,
	);
	if (exit) throw new Error(`Interactions browser/RPC proof failed (${exit})`);
} finally {
	server.kill();
	await server.exited;
	proxy.stop();
}
