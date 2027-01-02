// Additive. Applied earlier manifests and digests are intentionally unchanged.
import assert from "node:assert/strict";
import { Query, type TablesDB, TablesDBIndexType } from "node-appwrite";
import { geoV1Digest, geoV1Version } from "./geo-v1-contract.mts";
import { codeOf, waitFor } from "./provision.mts";
import type { Index } from "./schema.mts";
import {
	type ScoutingColumn,
	scoutingV1Columns,
	scoutingV1Digest,
	scoutingV1Tables,
	scoutingV1Version,
} from "./scouting-v1-contract.mts";

export {
	SCOUT_VERIFICATION,
	scoutingV1Columns,
	scoutingV1Digest,
	scoutingV1Tables,
	scoutingV1Version,
	VERIFICATION_ACTIONS,
} from "./scouting-v1-contract.mts";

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
	c: ScoutingColumn,
) {
	const base = { ...args, required: c.required };
	if (c.type === "point") await db.createPointColumn(base);
	else if (c.type === "datetime") await db.createDatetimeColumn(base);
	else if (c.type === "string")
		await db.createStringColumn({ ...base, size: c.size ?? 255 });
	else if (c.type === "boolean") await db.createBooleanColumn(base);
	else if (c.type === "enum")
		await db.createEnumColumn({
			...base,
			elements: c.elements ?? [],
			array: c.array ?? false,
		});
	else throw new Error("Unsupported scouting-v1 column");
}
async function ensureColumns(
	db: TablesDB,
	ref: { databaseId: string; tableId: string },
	columns: Record<string, ScoutingColumn>,
	applied: boolean,
) {
	for (const [key, c] of Object.entries(columns)) {
		const col = { ...ref, key };
		if (!(await optional(() => db.getColumn(col)))) {
			assert(!applied, "Applied scouting-v1 column missing");
			await createColumn(db, col, c);
		}
		await waitFor(async () => (await db.getColumn(col)).status);
		const a = (await db.getColumn(col)) as unknown as Record<string, unknown>;
		assert.equal(
			a.type,
			c.type === "enum" ? "string" : c.type,
			"scouting-v1 column type drift",
		);
		assert.equal(a.required, c.required, "scouting-v1 nullability drift");
		if (c.type !== "point") {
			assert.equal(
				a.array ?? false,
				c.array ?? false,
				"scouting-v1 array drift",
			);
			if (c.size) assert.equal(a.size, c.size, "scouting-v1 size drift");
			if (c.elements)
				assert.deepEqual(a.elements, c.elements, "scouting-v1 enum drift");
		}
		assert.ok(a.default === null || a.default === undefined);
	}
}
async function ensureIndexes(
	db: TablesDB,
	ref: { databaseId: string; tableId: string },
	indexes: Index[],
	applied: boolean,
) {
	for (const i of indexes) {
		const index = { ...ref, key: i.key };
		if (!(await optional(() => db.getIndex(index)))) {
			assert(!applied, "Applied scouting-v1 index missing");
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
		assert.deepEqual(
			(await db.getIndex(index)).columns,
			i.columns,
			"scouting-v1 index drift",
		);
	}
}
export async function provisionScoutingV1(db: TablesDB, databaseId: string) {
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
		rowId: scoutingV1Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(
			applied.digest,
			scoutingV1Digest,
			"scouting-v1 digest differs",
		);
	for (const [tableId, extension] of Object.entries(scoutingV1Columns)) {
		const ref = { databaseId, tableId };
		const table = await db.getTable(ref);
		assert.deepEqual(table.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(table.rowSecurity, true, `Row security drift: ${tableId}`);
		await ensureColumns(db, ref, extension.columns, !!applied);
		await ensureIndexes(db, ref, extension.indexes, !!applied);
	}
	for (const [tableId, table] of Object.entries(scoutingV1Tables)) {
		const ref = { databaseId, tableId };
		let actual = await optional(() => db.getTable(ref));
		if (!actual) {
			assert(!applied, "Applied scouting-v1 table missing");
			actual = await db.createTable({
				...ref,
				name: tableId,
				rowSecurity: true,
				permissions: [],
			});
		}
		assert.deepEqual(actual.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(actual.rowSecurity, true, `Row security drift: ${tableId}`);
		// Later versions add columns to these tables, so a rerun must accept them.
		const columns = await db.listColumns({
			...ref,
			queries: [Query.limit(100)],
		});
		for (const c of columns.columns)
			assert(applied || table.columns[c.key], "Unexpected scouting-v1 column");
		await ensureColumns(db, ref, table.columns, !!applied);
		await ensureIndexes(db, ref, table.indexes, !!applied);
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: { digest: scoutingV1Digest, appliedAt: new Date().toISOString() },
			permissions: [],
		});
	return { version: scoutingV1Version, digest: scoutingV1Digest };
}
