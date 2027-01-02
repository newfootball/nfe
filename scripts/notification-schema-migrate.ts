// Operator tool: applies the additive notification-v2 (moderation types,
// per-user preferences), notification-v3 (Web Push) then notification-v4
// (saved-search alerts) schemas. Idempotent; requires the notification-v1 marker.
import { resolve } from "node:path";
import { AppwriteException, Client, TablesDB } from "node-appwrite";

function need(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(`${name} is required`);
	return value;
}
async function main() {
	const db = new TablesDB(
		new Client()
			.setEndpoint(need("START_APPWRITE_ENDPOINT"))
			.setProject(need("START_APPWRITE_PROJECT"))
			.setKey(need("NFE_NOTIFICATION_SCHEMA_KEY")),
	);
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	const databaseId = need("START_APPWRITE_DATABASE");
	const { provisionNotificationV2 } = await import(
		`${directory}/notification-v2.mts`
	);
	const { provisionNotificationV3 } = await import(
		`${directory}/notification-v3.mts`
	);
	const { provisionNotificationV4 } = await import(
		`${directory}/notification-v4.mts`
	);
	return [
		await provisionNotificationV2(db, databaseId),
		await provisionNotificationV3(db, databaseId),
		await provisionNotificationV4(db, databaseId),
	];
}

if (import.meta.main) {
	try {
		process.stdout.write(`${JSON.stringify(await main())}\n`);
	} catch (error) {
		const message =
			error instanceof AppwriteException
				? `Appwrite refused the request (${error.code} ${error.type})`
				: error instanceof Error && error.message.endsWith(" is required")
					? error.message
					: "Notification schema migration failed (no secrets printed)";
		process.stderr.write(`${message}\n`);
		process.exitCode = 1;
	}
}
