// Operator tool: applies the additive message-clears-v1 schema (conversations
// deleted for oneself). Idempotent; requires the account-lifecycle-v1 marker.
import { resolve } from "node:path";
import { Client, TablesDB } from "node-appwrite";

function env(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(`Missing ${name}`);
	return value;
}
if (import.meta.main) {
	const db = new TablesDB(
		new Client()
			.setEndpoint(env("START_APPWRITE_ENDPOINT"))
			.setProject(env("START_APPWRITE_PROJECT"))
			.setKey(env("NFE_MESSAGE_CLEARS_SCHEMA_KEY")),
	);
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	const { provisionMessageClearsV1 } = await import(
		`${directory}/message-clears-v1.mts`
	);
	await provisionMessageClearsV1(db, env("START_APPWRITE_DATABASE"));
	process.stdout.write("message-clears-v1 schema ready.\n");
}
