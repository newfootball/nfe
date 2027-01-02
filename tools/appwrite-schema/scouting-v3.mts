// Additive. Applied earlier manifests and digests are intentionally unchanged.
import assert from "node:assert/strict";
import { type TablesDB, TablesDBIndexType } from "node-appwrite";
import { codeOf, waitFor } from "./provision.mts";
import type { Column, Index } from "./schema.mts";
import {
	scoutingV2Digest,
	scoutingV2Version,
} from "./scouting-v2-contract.mts";
import {
	scoutingV3Columns,
	scoutingV3Digest,
	scoutingV3Version,
} from "./scouting-v3-contract.mts";

export {
	scoutingV3Columns,
	scoutingV3Digest,
	scoutingV3Version,
} from "./scouting-v3-contract.mts";

type Ref = { databaseId: string; tableId: string };
async function optional<T>(read: () => Promise<T>) {
	try {
		return await read();
	} catch (e) {
		if (codeOf(e) !== 404) throw e;
	}
}
async function createColumn(
	db: TablesDB,
	col: Ref & { key: string },
	c: Column,
) {
	const base = { ...col, required: c.required };
	if (c.type === "integer")
		await db.createIntegerColumn({ ...base, array: c.array ?? false });
	else if (c.type === "datetime") await db.createDatetimeColumn(base);
	else if (c.type === "boolean") await db.createBooleanColumn(base);
	else if (c.type === "string")
		await db.createStringColumn({ ...base, size: c.size ?? 255 });
	else if (c.type === "enum")
		await db.createEnumColumn({
			...base,
			elements: c.elements ?? [],
			array: c.array ?? false,
		});
	else throw new Error("Unsupported scouting-v3 column");
}
async function ensureColumns(
	db: TablesDB,
	ref: Ref,
	columns: Record<string, Column>,
	applied: boolean,
) {
	for (const [key, c] of Object.entries(columns)) {
		const col = { ...ref, key };
		if (!(await optional(() => db.getColumn(col)))) {
			assert(!applied, "Applied scouting-v3 column missing");
			await createColumn(db, col, c);
		}
		await waitFor(async () => (await db.getColumn(col)).status);
		const a = (await db.getColumn(col)) as unknown as Record<string, unknown>;
		assert.equal(
			a.type,
			c.type === "enum" ? "string" : c.type,
			"scouting-v3 column type drift",
		);
		assert.equal(a.required, c.required, "scouting-v3 nullability drift");
		assert.equal(a.array ?? false, c.array ?? false, "scouting-v3 array drift");
		if (c.size) assert.equal(a.size, c.size, "scouting-v3 size drift");
		if (c.elements)
			assert.deepEqual(a.elements, c.elements, "scouting-v3 enum drift");
		assert.ok(a.default === null || a.default === undefined);
	}
}
async function ensureIndexes(
	db: TablesDB,
	ref: Ref,
	indexes: Index[],
	applied: boolean,
) {
	for (const i of indexes) {
		const index = { ...ref, key: i.key };
		if (!(await optional(() => db.getIndex(index)))) {
			assert(!applied, "Applied scouting-v3 index missing");
			await db.createIndex({
				...index,
				columns: i.columns,
				type:
					i.type === "unique"
						? TablesDBIndexType.Unique
						: TablesDBIndexType.Key,
			});
		}
		await waitFor(async () => (await db.getIndex(index)).status);
		const a = await db.getIndex(index);
		assert.equal(a.type, i.type, "scouting-v3 index type drift");
		assert.deepEqual(a.columns, i.columns, "scouting-v3 index drift");
	}
}
export async function provisionScoutingV3(db: TablesDB, databaseId: string) {
	assert.equal(
		(
			await db.getRow({
				databaseId,
				tableId: "schema_versions",
				rowId: scoutingV2Version,
			})
		).digest,
		scoutingV2Digest,
		"scouting-v2 prerequisite differs",
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: scoutingV3Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(
			applied.digest,
			scoutingV3Digest,
			"scouting-v3 digest differs",
		);
	for (const [tableId, extension] of Object.entries(scoutingV3Columns)) {
		const ref = { databaseId, tableId };
		const table = await db.getTable(ref);
		assert.deepEqual(table.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(table.rowSecurity, true, `Row security drift: ${tableId}`);
		await ensureColumns(db, ref, extension.columns, !!applied);
		await ensureIndexes(db, ref, extension.indexes, !!applied);
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: { digest: scoutingV3Digest, appliedAt: new Date().toISOString() },
			permissions: [],
		});
	return { version: scoutingV3Version, digest: scoutingV3Digest };
}
