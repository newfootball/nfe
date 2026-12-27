// Additive. Applied earlier manifests and digests are intentionally unchanged.
import assert from "node:assert/strict";
import { Query, type TablesDB, TablesDBIndexType } from "node-appwrite";
import {
	accountLifecycleDigest,
	accountLifecycleVersion,
} from "./account-lifecycle-v1-contract.mts";
import {
	messageClearsDigest,
	messageClearsTables,
	messageClearsVersion,
} from "./message-clears-v1-contract.mts";
import { codeOf, waitFor } from "./provision.mts";
import type { Table } from "./schema.mts";

async function optional<T>(read: () => Promise<T>) {
	try {
		return await read();
	} catch (e) {
		if (codeOf(e) !== 404) throw e;
	}
}
type Ref = { databaseId: string; tableId: string };

async function ensureColumns(
	db: TablesDB,
	ref: Ref,
	table: Table,
	applied: boolean,
) {
	const columns = await db.listColumns({
		...ref,
		queries: [Query.limit(100)],
	});
	for (const c of columns.columns)
		assert(table.columns[c.key], "Unexpected message-clears column");
	for (const [key, c] of Object.entries(table.columns)) {
		const col = { ...ref, key };
		if (!(await optional(() => db.getColumn(col)))) {
			assert(!applied, "Applied message-clears column missing");
			const args = { ...col, required: c.required };
			if (c.type === "string")
				await db.createStringColumn({ ...args, size: c.size ?? 255 });
			else if (c.type === "datetime") await db.createDatetimeColumn(args);
			else if (c.type === "integer") await db.createIntegerColumn(args);
			else throw new Error("Unsupported message-clears column");
		}
		await waitFor(async () => (await db.getColumn(col)).status);
		const a = await db.getColumn(col);
		assert.equal(a.type, c.type);
		assert.equal(a.required, c.required);
		assert.equal(a.array, false);
		if (c.size) assert.equal((a as unknown as { size: number }).size, c.size);
	}
}

async function ensureIndexes(
	db: TablesDB,
	ref: Ref,
	table: Table,
	applied: boolean,
) {
	const indexes = await db.listIndexes({
		...ref,
		queries: [Query.limit(100)],
	});
	for (const i of indexes.indexes)
		assert(
			table.indexes.some((expected) => expected.key === i.key),
			"Unexpected message-clears index",
		);
	for (const i of table.indexes) {
		const index = { ...ref, key: i.key };
		if (!(await optional(() => db.getIndex(index)))) {
			assert(!applied, "Applied message-clears index missing");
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
		assert.equal(a.type, i.type);
		assert.deepEqual(a.columns, i.columns);
	}
}

export async function provisionMessageClearsV1(
	db: TablesDB,
	databaseId: string,
) {
	assert.equal(
		(
			await db.getRow({
				databaseId,
				tableId: "schema_versions",
				rowId: accountLifecycleVersion,
			})
		).digest,
		accountLifecycleDigest,
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: messageClearsVersion,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied) assert.equal(applied.digest, messageClearsDigest);
	for (const [tableId, table] of Object.entries(messageClearsTables)) {
		const ref = { databaseId, tableId };
		let actual = await optional(() => db.getTable(ref));
		if (!actual) {
			assert(!applied, "Applied message-clears table missing");
			actual = await db.createTable({
				...ref,
				name: tableId,
				rowSecurity: true,
				permissions: [],
			});
		}
		assert.deepEqual(actual.$permissions, []);
		assert.equal(actual.rowSecurity, true);
		await ensureColumns(db, ref, table, Boolean(applied));
		await ensureIndexes(db, ref, table, Boolean(applied));
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: {
				digest: messageClearsDigest,
				appliedAt: new Date().toISOString(),
			},
			permissions: [],
		});
	return { version: messageClearsVersion, digest: messageClearsDigest };
}
