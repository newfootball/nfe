// Additive v2. Extends the notification type enum in place and adds per-user
// preferences. Never deletes a table, column, index or row.
import assert from "node:assert/strict";
import { Query, type TablesDB, TablesDBIndexType } from "node-appwrite";
import { checkColumn, codeOf, waitFor } from "./notification-v1.mts";
import {
	notificationV1Digest,
	notificationV1Version,
} from "./notification-v1-contract.mts";
import {
	notificationV1Types,
	notificationV2Digest,
	notificationV2Tables,
	notificationV2TypeColumns,
	notificationV2Types,
	notificationV2Version,
} from "./notification-v2-contract.mts";
import { notificationV4Types } from "./notification-v4-contract.mts";

export {
	notificationV2Digest,
	notificationV2Tables,
	notificationV2Types,
	notificationV2Version,
} from "./notification-v2-contract.mts";

async function optional<T>(read: () => Promise<T>): Promise<T | undefined> {
	try {
		return await read();
	} catch (error) {
		if (codeOf(error) !== 404) throw error;
	}
}
const sorted = (v: unknown) => JSON.stringify([...(v as string[])].sort());

export async function provisionNotificationV2(
	db: TablesDB,
	databaseId: string,
) {
	const prerequisite = await db.getRow({
		databaseId,
		tableId: "schema_versions",
		rowId: notificationV1Version,
	});
	assert.equal(
		prerequisite.digest,
		notificationV1Digest,
		"notification-v1 prerequisite differs",
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: notificationV2Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(
			applied.digest,
			notificationV2Digest,
			"notification-v2 digest differs",
		);
	for (const tableId of notificationV2TypeColumns) {
		const ref = { databaseId, tableId, key: "type" };
		const column = (await db.getColumn(ref)) as unknown as {
			elements: string[];
			required: boolean;
		};
		if (sorted(column.elements) === sorted(notificationV1Types)) {
			assert(!applied, "Applied notification-v2 enum missing");
			await db.updateEnumColumn({
				...ref,
				elements: notificationV2Types,
				required: true,
				xdefault: null,
			});
		}
		await waitFor(async () => (await db.getColumn(ref)).status);
		const actual = (await db.getColumn(ref)) as unknown as {
			elements: string[];
			required: boolean;
		};
		assert(
			[notificationV2Types, notificationV4Types].some(
				(types) => sorted(actual.elements) === sorted(types),
			),
			"notification-v2 enum drift",
		);
		assert.equal(actual.required, true);
	}
	for (const [tableId, table] of Object.entries(notificationV2Tables)) {
		const ref = { databaseId, tableId };
		let existing = await optional(() => db.getTable(ref));
		if (!existing) {
			assert(!applied, "Applied notification-v2 table missing");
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
				assert(!applied, "Applied notification-v2 column missing");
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
				assert(!applied, "Applied notification-v2 index missing");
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
				digest: notificationV2Digest,
				appliedAt: new Date().toISOString(),
			},
			permissions: [],
		});
	return { version: notificationV2Version, digest: notificationV2Digest };
}
