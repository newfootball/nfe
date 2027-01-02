// Additive. Applied earlier manifests and digests are intentionally unchanged.
import assert from "node:assert/strict";
import { Query, type TablesDB, TablesDBIndexType } from "node-appwrite";
import { codeOf, waitFor } from "./provision.mts";
import type { Column, Index, Table } from "./schema.mts";
import {
	scoutingV1Digest,
	scoutingV1Version,
} from "./scouting-v1-contract.mts";
import {
	scoutingV2Columns,
	scoutingV2Digest,
	scoutingV2Tables,
	scoutingV2Version,
} from "./scouting-v2-contract.mts";
import { scoutingV4Columns } from "./scouting-v4-contract.mts";

export {
	PUBLIC_PROFILE_FIELDS,
	scoutingV2Columns,
	scoutingV2Digest,
	scoutingV2Tables,
	scoutingV2Version,
} from "./scouting-v2-contract.mts";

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
	else if (c.type === "string")
		await db.createStringColumn({ ...base, size: c.size ?? 255 });
	else if (c.type === "enum")
		await db.createEnumColumn({
			...base,
			elements: c.elements ?? [],
			array: c.array ?? false,
		});
	else throw new Error("Unsupported scouting-v2 column");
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
			assert(!applied, "Applied scouting-v2 column missing");
			await createColumn(db, col, c);
		}
		await waitFor(async () => (await db.getColumn(col)).status);
		const a = (await db.getColumn(col)) as unknown as Record<string, unknown>;
		assert.equal(
			a.type,
			c.type === "enum" ? "string" : c.type,
			"scouting-v2 column type drift",
		);
		assert.equal(a.required, c.required, "scouting-v2 nullability drift");
		assert.equal(a.array ?? false, c.array ?? false, "scouting-v2 array drift");
		if (c.size) assert.equal(a.size, c.size, "scouting-v2 size drift");
		if (c.elements)
			assert.deepEqual(a.elements, c.elements, "scouting-v2 enum drift");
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
			assert(!applied, "Applied scouting-v2 index missing");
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
		assert.equal(a.type, i.type, "scouting-v2 index type drift");
		assert.deepEqual(a.columns, i.columns, "scouting-v2 index drift");
	}
}
export async function provisionScoutingV2(db: TablesDB, databaseId: string) {
	assert.equal(
		(
			await db.getRow({
				databaseId,
				tableId: "schema_versions",
				rowId: scoutingV1Version,
			})
		).digest,
		scoutingV1Digest,
		"scouting-v1 prerequisite differs",
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: scoutingV2Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(
			applied.digest,
			scoutingV2Digest,
			"scouting-v2 digest differs",
		);
	for (const [tableId, extension] of Object.entries(scoutingV2Columns)) {
		const ref = { databaseId, tableId };
		const table = await db.getTable(ref);
		assert.deepEqual(table.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(table.rowSecurity, true, `Row security drift: ${tableId}`);
		await ensureColumns(db, ref, extension.columns, !!applied);
		await ensureIndexes(db, ref, extension.indexes, !!applied);
	}
	for (const [tableId, table] of Object.entries(scoutingV2Tables) as [
		string,
		Table,
	][]) {
		const ref = { databaseId, tableId };
		let actual = await optional(() => db.getTable(ref));
		if (!actual) {
			assert(!applied, "Applied scouting-v2 table missing");
			actual = await db.createTable({
				...ref,
				name: tableId,
				rowSecurity: true,
				permissions: [],
			});
		}
		assert.deepEqual(actual.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(actual.rowSecurity, true, `Row security drift: ${tableId}`);
		const columns = await db.listColumns({
			...ref,
			queries: [Query.limit(100)],
		});
		for (const c of columns.columns)
			assert(
				table.columns[c.key] ?? scoutingV4Columns[tableId]?.columns[c.key],
				"Unexpected scouting-v2 column",
			);
		await ensureColumns(db, ref, table.columns, !!applied);
		await ensureIndexes(db, ref, table.indexes, !!applied);
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: { digest: scoutingV2Digest, appliedAt: new Date().toISOString() },
			permissions: [],
		});
	return { version: scoutingV2Version, digest: scoutingV2Digest };
}
