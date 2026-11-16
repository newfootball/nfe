// Operator tool: applies the additive account-suspension-v1 schema (admin account
// suspensions). Idempotent; requires the account-lifecycle-v1 marker.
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
			.setKey(env("NFE_SUSPENSION_SCHEMA_KEY")),
	);
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	const { provisionAccountSuspensionV1 } = await import(
		`${directory}/account-suspension-v1.mts`
	);
	await provisionAccountSuspensionV1(db, env("START_APPWRITE_DATABASE"));
	process.stdout.write("account-suspension-v1 schema ready.\n");
}
