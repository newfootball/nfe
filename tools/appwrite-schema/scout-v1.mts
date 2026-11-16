// Additive. Applied earlier manifests and digests are intentionally unchanged.
import assert from "node:assert/strict";
import { type TablesDB, TablesDBIndexType } from "node-appwrite";
import { geoV1Digest, geoV1Version } from "./geo-v1-contract.mts";
import { codeOf, waitFor } from "./provision.mts";
import {
	type ScoutColumn,
	scoutV1Columns,
	scoutV1Digest,
	scoutV1Version,
} from "./scout-v1-contract.mts";

export {
	scoutV1Columns,
	scoutV1Digest,
	scoutV1Version,
} from "./scout-v1-contract.mts";

async function optional<T>(read: () => Promise<T>) {
	try {
		return await read();
	} catch (e) {
		if (codeOf(e) !== 404) throw e;
	}
}
async function createColumn(
	db: TablesDB,
	args: { databaseId: string; tableId: string; key: string },
	c: ScoutColumn,
) {
	if (c.type === "string")
		await db.createStringColumn({ ...args, required: false, size: c.size });
	else await db.createBooleanColumn({ ...args, required: false });
}
export async function provisionScoutV1(db: TablesDB, databaseId: string) {
	assert.equal(
		(
			await db.getRow({
				databaseId,
				tableId: "schema_versions",
				rowId: geoV1Version,
			})
		).digest,
		geoV1Digest,
		"geo-v1 prerequisite differs",
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: scoutV1Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(applied.digest, scoutV1Digest, "scout-v1 digest differs");
	for (const [tableId, extension] of Object.entries(scoutV1Columns)) {
		const ref = { databaseId, tableId };
		const table = await db.getTable(ref);
		assert.deepEqual(table.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(table.rowSecurity, true, `Row security drift: ${tableId}`);
		for (const [key, c] of Object.entries(extension.columns)) {
			const col = { ...ref, key };
			if (!(await optional(() => db.getColumn(col)))) {
				assert(!applied, "Applied scout-v1 column missing");
				await createColumn(db, col, c);
			}
			await waitFor(async () => (await db.getColumn(col)).status);
			const a = (await db.getColumn(col)) as unknown as Record<string, unknown>;
			assert.equal(a.type, c.type, "scout-v1 column type drift");
			assert.equal(a.required, false, "scout-v1 nullability drift");
			if (c.type === "string")
				assert.equal(a.size, c.size, "scout-v1 size drift");
		}
		for (const i of extension.indexes) {
			const index = { ...ref, key: i.key };
			if (!(await optional(() => db.getIndex(index)))) {
				assert(!applied, "Applied scout-v1 index missing");
				await db.createIndex({
					...index,
					columns: i.columns,
					type: TablesDBIndexType.Key,
				});
			}
			await waitFor(async () => (await db.getIndex(index)).status);
			assert.deepEqual(
				(await db.getIndex(index)).columns,
				i.columns,
				"scout-v1 index drift",
			);
		}
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: { digest: scoutV1Digest, appliedAt: new Date().toISOString() },
			permissions: [],
		});
	return { version: scoutV1Version, digest: scoutV1Digest };
}
