// Operator tool: applies the additive account-export-v1 schema (personal data
// export requests). Idempotent; requires the account-lifecycle-v1 marker.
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
			.setKey(env("NFE_EXPORT_SCHEMA_KEY")),
	);
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	const { provisionAccountExportV1 } = await import(
		`${directory}/account-export-v1.mts`
	);
	await provisionAccountExportV1(db, env("START_APPWRITE_DATABASE"));
	process.stdout.write("account-export-v1 schema ready.\n");
}
