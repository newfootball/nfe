// Additive v4. Extends the notification type enum in place. Never deletes a
// table, column, index or row.
import assert from "node:assert/strict";
import type { TablesDB } from "node-appwrite";
import { codeOf, waitFor } from "./notification-v1.mts";
import { notificationV2Types } from "./notification-v2-contract.mts";
import {
	notificationV3Digest,
	notificationV3Version,
} from "./notification-v3-contract.mts";
import {
	notificationV4Digest,
	notificationV4TypeColumns,
	notificationV4Types,
	notificationV4Version,
} from "./notification-v4-contract.mts";

export {
	notificationV4Digest,
	notificationV4Types,
	notificationV4Version,
} from "./notification-v4-contract.mts";

const sorted = (v: string[]) => JSON.stringify([...v].sort());

export async function provisionNotificationV4(
	db: TablesDB,
	databaseId: string,
) {
	const version = (rowId: string) => ({
		databaseId,
		tableId: "schema_versions",
		rowId,
	});
	const prerequisite = await db.getRow(version(notificationV3Version));
	assert.equal(
		prerequisite.digest,
		notificationV3Digest,
		"notification-v3 prerequisite differs",
	);
	const marker = version(notificationV4Version);
	const applied = await db.getRow(marker).catch((error: unknown) => {
		if (codeOf(error) !== 404) throw error;
	});
	if (applied)
		assert.equal(
			applied.digest,
			notificationV4Digest,
			"notification-v4 digest differs",
		);
	for (const tableId of notificationV4TypeColumns) {
		const ref = { databaseId, tableId, key: "type" };
		const read = async () =>
			(await db.getColumn(ref)) as unknown as {
				elements: string[];
				required: boolean;
				status: string;
			};
		if (sorted((await read()).elements) === sorted(notificationV2Types)) {
			assert(!applied, "Applied notification-v4 enum missing");
			await db.updateEnumColumn({
				...ref,
				elements: notificationV4Types,
				required: true,
				xdefault: null,
			});
		}
		await waitFor(async () => (await read()).status);
		const actual = await read();
		assert.equal(
			sorted(actual.elements),
			sorted(notificationV4Types),
			"notification-v4 enum drift",
		);
		assert.equal(actual.required, true);
	}
	if (!applied)
		await db.createRow({
			...marker,
			data: {
				digest: notificationV4Digest,
				appliedAt: new Date().toISOString(),
			},
			permissions: [],
		});
	return { version: notificationV4Version, digest: notificationV4Digest };
}
