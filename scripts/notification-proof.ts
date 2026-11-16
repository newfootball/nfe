import { chmod, mkdir } from "node:fs/promises";
import { suiteOrigin, suitePort } from "./e2e-suites";
import { localStacks } from "./local-stacks";
import { databaseId, fixtures } from "./notification-fixtures";
import { notificationProxy } from "./notification-proxy";

const { endpoint, state } = localStacks.notification;

const { c, fixture } = await fixtures();

const proxy = notificationProxy(endpoint, c.notificationKey);
const env = {
	...process.env,
	START_APP_ORIGIN: suiteOrigin("notifications"),
	START_APPWRITE_ENDPOINT: proxy.endpoint,
	NFE_NOTIFICATION_PROXY_ENDPOINT: proxy.endpoint,
	NFE_NOTIFICATION_PROXY_CONTROL: proxy.control,
	NFE_NOTIFICATION_PROXY_TOKEN: proxy.token,
	TZ: "UTC",
	START_APPWRITE_PROJECT: c.project,
	START_APPWRITE_SESSION_KEY: c.sessionKey,
	START_APPWRITE_PROFILE_WRITER_KEY: c.writerKey,
	START_APPWRITE_INTERACTION_WRITER_KEY: c.writerKey,
	START_APPWRITE_FOLLOW_WRITER_KEY: c.writerKey,
	START_APPWRITE_NOTIFICATION_WRITER_KEY: c.notificationKey,
	START_APPWRITE_MESSAGING_WRITER_KEY: c.messagingKey,
	START_APPWRITE_FEED_READER_KEY: c.readerKey,
	START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: c.accountKey,
	START_APPWRITE_DATABASE: databaseId,
	START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
	PORT: String(suitePort("notifications")),
	NODE_ENV: "production",
};
const secrets = [
	proxy.token,
	c.proofKey,
	c.writerKey,
	c.sessionKey,
	c.readerKey,
	c.notificationKey,
	c.messagingKey,
	c.accountKey,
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
			throw new Error("Notifications proof server exited");
		await Bun.sleep(250);
	}
	if (!ready) throw new Error("Notifications proof server not ready");
	const p = Bun.spawn(
		[
			"bun",
			"x",
			"--no-install",
			"playwright",
			"test",
			"--project",
			"notifications",
		],
		{ cwd: `${import.meta.dir}/..`, env, stdout: "pipe", stderr: "pipe" },
	);
	const [out, err, exit] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
		p.exited,
	]);
	const runtimeSecrets = Bun.file(`${state}/runtime-secrets.json`);
	if (await runtimeSecrets.exists())
		secrets.push(...((await runtimeSecrets.json()) as string[]));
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
			content.includes("START_APPWRITE_NOTIFICATION_WRITER_KEY") ||
			secrets.some((s) => content.includes(s))
		)
			throw new Error("Notifications sensitive bundle scan failed");
		scanned++;
	}
	if (secrets.some((s) => diagnostic.includes(s)))
		throw new Error("Proof diagnostics contain secret");
	const logContent = await Bun.file(log).text();
	if (secrets.some((s) => logContent.includes(s)))
		throw new Error("Notifications server log contains secret");
	await mkdir(`${import.meta.dir}/../evidence`, { recursive: true });
	await Bun.write(
		`${import.meta.dir}/../evidence/notifications-synthetic.json`,
		`${JSON.stringify(
			{
				at: new Date().toISOString(),
				appwrite: "2.6.2",
				source: "synthetic only",
				testExit: exit,
				durability: (await Bun.file(`${state}/durability-result.json`).exists())
					? await Bun.file(`${state}/durability-result.json`).json()
					: null,
				messageIntegration: (await Bun.file(
					`${state}/message-result.json`,
				).exists())
					? await Bun.file(`${state}/message-result.json`).json()
					: null,
				databaseId,
				sensitiveScan: { files: scanned, matches: 0 },
				buildSha256: new Bun.CryptoHasher("sha256")
					.update(
						await Bun.file(
							`${import.meta.dir}/../dist/server/server.js`,
						).arrayBuffer(),
					)
					.digest("hex"),
				limitations: [
					"Notification58 synthetic proof only",
					"MESSAGE integration covers synthetic accepted59 business producer only",
					"No real import or production acceptance",
				],
			},
			null,
			2,
		)}\n`,
	);
	if (exit) throw new Error(`Notifications browser/RPC proof failed (${exit})`);
} finally {
	server.kill();
	await server.exited;
	proxy.stop();
}
