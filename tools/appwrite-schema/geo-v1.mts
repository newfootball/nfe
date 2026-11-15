// Additive. Applied earlier manifests and digests are intentionally unchanged.
import assert from "node:assert/strict";
import { type TablesDB, TablesDBIndexType } from "node-appwrite";
import {
	type GeoColumn,
	geoV1Columns,
	geoV1Digest,
	geoV1Version,
} from "./geo-v1-contract.mts";
import { homeV1Digest, homeV1Version } from "./home-v1-contract.mts";
import { codeOf, waitFor } from "./provision.mts";

export {
	geoV1Columns,
	geoV1Digest,
	geoV1Version,
} from "./geo-v1-contract.mts";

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
	c: GeoColumn,
) {
	if (c.type === "string")
		await db.createStringColumn({
			...args,
			required: false,
			size: c.size ?? 255,
		});
	else if (c.type === "point")
		await db.createPointColumn({ ...args, required: false });
	else throw new Error("Unsupported geo-v1 column");
}
export async function provisionGeoV1(db: TablesDB, databaseId: string) {
	assert.equal(
		(
			await db.getRow({
				databaseId,
				tableId: "schema_versions",
				rowId: homeV1Version,
			})
		).digest,
		homeV1Digest,
		"home-v1 prerequisite differs",
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: geoV1Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(applied.digest, geoV1Digest, "geo-v1 digest differs");
	for (const [tableId, extension] of Object.entries(geoV1Columns)) {
		const ref = { databaseId, tableId };
		const table = await db.getTable(ref);
		assert.deepEqual(table.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(table.rowSecurity, true, `Row security drift: ${tableId}`);
		for (const [key, c] of Object.entries(extension.columns)) {
			const col = { ...ref, key };
			if (!(await optional(() => db.getColumn(col)))) {
				assert(!applied, "Applied geo-v1 column missing");
				await createColumn(db, col, c);
			}
			await waitFor(async () => (await db.getColumn(col)).status);
			const a = (await db.getColumn(col)) as unknown as Record<string, unknown>;
			assert.equal(a.type, c.type, "geo-v1 column type drift");
			assert.equal(a.required, false, "geo-v1 nullability drift");
			if (c.type === "string")
				assert.equal(a.size, c.size, "geo-v1 size drift");
		}
		for (const i of extension.indexes) {
			const index = { ...ref, key: i.key };
			if (!(await optional(() => db.getIndex(index)))) {
				assert(!applied, "Applied geo-v1 index missing");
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
				"geo-v1 index drift",
			);
		}
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: { digest: geoV1Digest, appliedAt: new Date().toISOString() },
			permissions: [],
		});
	return { version: geoV1Version, digest: geoV1Digest };
}
