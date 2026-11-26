import { Client, TablesDB } from "node-appwrite";
import { bootstrap } from "./auth-bootstrap";
import { suiteOrigin } from "./e2e-suites";
import { localStacks } from "./local-stacks";
import { provisionRuntimeSchemas, runtimeEnv } from "./synthetic-runtime";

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
await provisionRuntimeSchemas(db, databaseId);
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
			...runtimeEnv(localStacks.auth, { accountKey: credentials.lifecycleKey }),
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
