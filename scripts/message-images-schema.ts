// Operator tool: applies the additive message-images-v1 schema (one image
// per private message). Idempotent; requires the account-lifecycle-v1 marker.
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
			.setKey(env("NFE_MESSAGE_IMAGES_SCHEMA_KEY")),
	);
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	const { provisionMessageImagesV1 } = await import(
		`${directory}/message-images-v1.mts`
	);
	await provisionMessageImagesV1(db, env("START_APPWRITE_DATABASE"));
	process.stdout.write("message-images-v1 schema ready.\n");
}
