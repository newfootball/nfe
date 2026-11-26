import assert from "node:assert/strict";
import { resolve } from "node:path";
import { Client, Query, TablesDB } from "node-appwrite";
import { localStacks } from "./local-stacks";
import { bootstrap } from "./profile-bootstrap";
import { provisionRuntimeSchemas } from "./synthetic-runtime";

const { endpoint } = localStacks.profile;
export const profileDatabase = `profile-proof-${crypto.randomUUID().slice(0, 8)}`;
export async function provisionProfiles() {
	const c = await bootstrap();
	const db = new TablesDB(
		new Client().setEndpoint(endpoint).setProject(c.project).setKey(c.proofKey),
	);
	await provisionRuntimeSchemas(db, profileDatabase, [
		["account-export-v1", "provisionAccountExportV1"],
	]);
	return c;
}
if (import.meta.main) {
	await provisionProfiles();
	process.stdout.write(
		"Profile schema v1 + additive v2 ready (synthetic only).\n",
	);
}

export async function verifyProfileSchemaRerun(
	credentials: Awaited<ReturnType<typeof bootstrap>>,
) {
	const db = new TablesDB(
		new Client()
			.setEndpoint(endpoint)
			.setProject(credentials.project)
			.setKey(credentials.proofKey),
	);
	const snapshot = async () =>
		Promise.all(
			["profiles", "private_profiles", "schema_versions"].map((tableId) =>
				db.listRows({
					databaseId: profileDatabase,
					tableId,
					queries: [Query.orderAsc("$id"), Query.limit(100)],
				}),
			),
		);
	const { provisionProfileV2 } = await import(
		resolve(import.meta.dir, "../tools/appwrite-schema/profile-v2.mts")
	);
	const before = await snapshot();
	await provisionProfileV2(db, profileDatabase);
	await provisionProfileV2(db, profileDatabase);
	assert.deepEqual(
		await snapshot(),
		before,
		"v2 replay changed rows, dates, nulls, version markers or ACLs",
	);
}
