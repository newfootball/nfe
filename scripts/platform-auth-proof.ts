import { resolve } from "node:path";
import { Client, TablesDB } from "node-appwrite";
import { bootstrap } from "./auth-bootstrap";
import { suiteOrigin } from "./e2e-suites";
import { localStacks } from "./local-stacks";

const { endpoint } = localStacks.auth;

const databaseId = "platform-auth-proof";

// Requires the existing dedicated synthetic auth stack and its coordinator slot.
const credentials = await bootstrap();
if (!credentials.schemaKey || !credentials.lifecycleKey)
	throw new Error("Stale auth credentials: run auth:down, then auth:up.");
const db = new TablesDB(
	new Client()
		.setEndpoint(endpoint)
		.setProject(credentials.project)
		.setKey(credentials.schemaKey),
);
const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
try {
	await db.getRow({
		databaseId,
		tableId: "schema_versions",
		rowId: "v2-club-profile",
	});
} catch (error) {
	if ((error as { code?: number }).code !== 404) throw error;
	const { provision } = await import(`${directory}/provision.mts`);
	await provision(db, databaseId);
}
for (const [file, name] of [
	["profile-v2", "provisionProfileV2"],
	["media-v3", "provisionMediaV3"],
	["messaging", "provisionMessaging"],
	["notification-v1", "provisionNotificationV1"],
	["lifecycle-v1", "provisionLifecycleV1"],
	["account-lifecycle-v1", "provisionAccountLifecycleV1"],
	["home-v1", "provisionHomeV1"],
	["geo-v1", "provisionGeoV1"],
	["scout-v1", "provisionScoutV1"],
	["scouting-v1", "provisionScoutingV1"],
	["scouting-v2", "provisionScoutingV2"],
] as const)
	await (await import(`${directory}/${file}.mts`))[name](db, databaseId);
const proof = Bun.spawn(
	[
		"bun",
		"x",
		"--no-install",
		"playwright",
		"test",
		"--project",
		"platform-auth",
	],
	{
		cwd: `${import.meta.dir}/..`,
		env: {
			...process.env,
			START_APP_ORIGIN: suiteOrigin("platform-auth"),
			START_APPWRITE_ENDPOINT: endpoint,
			START_APPWRITE_PROJECT: credentials.project,
			START_APPWRITE_SESSION_KEY: credentials.sessionKey,
			START_APPWRITE_DATABASE: databaseId,
			START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: credentials.lifecycleKey,
			START_OAUTH_REDIS_URL: `redis://127.0.0.1:${localStacks.auth.authStatePort}`,
			START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
		},
		stdout: "pipe",
		stderr: "pipe",
	},
);
const [stdout, stderr, code] = await Promise.all([
	new Response(proof.stdout).text(),
	new Response(proof.stderr).text(),
	proof.exited,
]);
let output = stdout + stderr;
for (const secret of [
	credentials.proofKey,
	credentials.sessionKey,
	credentials.schemaKey,
	credentials.lifecycleKey,
])
	output = output.replaceAll(secret, "[REDACTED]");
process.stdout.write(output);
process.exit(code);
