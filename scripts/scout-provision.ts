// Operator tool: applies the additive scout-v1 schema (profile level and openness).
import { resolve } from "node:path";
import { Client, TablesDB } from "node-appwrite";

function env(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(`Missing ${name}`);
	return value;
}
if (import.meta.main) {
	const client = new Client()
		.setEndpoint(env("START_APPWRITE_ENDPOINT"))
		.setProject(env("START_APPWRITE_PROJECT"))
		.setKey(env("NFE_SCOUT_SCHEMA_KEY"));
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	await (await import(`${directory}/scout-v1.mts`)).provisionScoutV1(
		new TablesDB(client),
		env("START_APPWRITE_DATABASE"),
	);
	process.stdout.write("scout-v1 schema ready.\n");
}
