// Additive v3: Web Push preferences and subscriptions. Never deletes a table,
// column, index or row.
import assert from "node:assert/strict";
import { Query, type TablesDB, TablesDBIndexType } from "node-appwrite";
import { checkColumn, codeOf, waitFor } from "./notification-v1.mts";
import {
	notificationV2Digest,
	notificationV2Version,
} from "./notification-v2-contract.mts";
import {
	notificationV3Digest,
	notificationV3Tables,
	notificationV3Version,
} from "./notification-v3-contract.mts";

export {
	notificationV3Digest,
	notificationV3Tables,
	notificationV3Version,
} from "./notification-v3-contract.mts";

async function optional<T>(read: () => Promise<T>): Promise<T | undefined> {
	try {
		return await read();
	} catch (error) {
		if (codeOf(error) !== 404) throw error;
	}
}

export async function provisionNotificationV3(
	db: TablesDB,
	databaseId: string,
) {
	const prerequisite = await db.getRow({
		databaseId,
		tableId: "schema_versions",
		rowId: notificationV2Version,
	});
	assert.equal(
		prerequisite.digest,
		notificationV2Digest,
		"notification-v2 prerequisite differs",
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: notificationV3Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(
			applied.digest,
			notificationV3Digest,
			"notification-v3 digest differs",
		);
	for (const [tableId, table] of Object.entries(notificationV3Tables)) {
		const ref = { databaseId, tableId };
		let existing = await optional(() => db.getTable(ref));
		if (!existing) {
			assert(!applied, "Applied notification-v3 table missing");
			existing = await db.createTable({
				...ref,
				name: tableId,
				permissions: [],
				rowSecurity: true,
			});
		}
		assert.deepEqual(existing.$permissions, [], `Unsafe table ACL: ${tableId}`);
		assert.equal(existing.rowSecurity, true, `Row security drift: ${tableId}`);
		const columns = await db.listColumns({
			...ref,
			queries: [Query.limit(100)],
		});
		for (const column of columns.columns)
			assert.ok(
				table.columns[column.key],
				`Unexpected column: ${tableId}.${column.key}`,
			);
		for (const [key, column] of Object.entries(table.columns)) {
			const col = { ...ref, key };
			if (!(await optional(() => db.getColumn(col)))) {
				assert(!applied, "Applied notification-v3 column missing");
				const args = {
					...col,
					required: column.required,
					array: column.array ?? false,
				};
				if (column.type === "enum")
					await db.createEnumColumn({
						...args,
						elements: column.elements ?? [],
					});
				else if (column.type === "datetime")
					await db.createDatetimeColumn(args);
				else await db.createStringColumn({ ...args, size: column.size ?? 255 });
			}
			await waitFor(async () => (await db.getColumn(col)).status);
			checkColumn(column, await db.getColumn(col));
		}
		for (const index of table.indexes) {
			const ix = { ...ref, key: index.key };
			if (!(await optional(() => db.getIndex(ix)))) {
				assert(!applied, "Applied notification-v3 index missing");
				await db.createIndex({
					...ix,
					columns: index.columns,
					type:
						index.type === "unique"
							? TablesDBIndexType.Unique
							: TablesDBIndexType.Key,
				});
			}
			await waitFor(async () => (await db.getIndex(ix)).status);
			const actual = await db.getIndex(ix);
			assert.equal(actual.type, index.type);
			assert.deepEqual(actual.columns, index.columns, "Index drift");
		}
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: {
				digest: notificationV3Digest,
				appliedAt: new Date().toISOString(),
			},
			permissions: [],
		});
	return { version: notificationV3Version, digest: notificationV3Digest };
}
