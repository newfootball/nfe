// Additive. Applied earlier manifests and digests are intentionally unchanged.
import assert from "node:assert/strict";
import { type TablesDB, TablesDBIndexType } from "node-appwrite";
import {
	mediaQuotaV1Digest,
	mediaQuotaV1Indexes,
	mediaQuotaV1Version,
} from "./media-quota-v1-contract.mts";
import { mediaV3Digest, mediaV3Version } from "./media-v3-contract.mts";
import { codeOf, waitFor } from "./provision.mts";

export {
	mediaQuotaV1Digest,
	mediaQuotaV1Indexes,
	mediaQuotaV1Version,
} from "./media-quota-v1-contract.mts";

async function optional<T>(read: () => Promise<T>) {
	try {
		return await read();
	} catch (e) {
		if (codeOf(e) !== 404) throw e;
	}
}
export async function provisionMediaQuotaV1(db: TablesDB, databaseId: string) {
	assert.equal(
		(
			await db.getRow({
				databaseId,
				tableId: "schema_versions",
				rowId: mediaV3Version,
			})
		).digest,
		mediaV3Digest,
		"media-v3 prerequisite differs",
	);
	const marker = {
		databaseId,
		tableId: "schema_versions",
		rowId: mediaQuotaV1Version,
	};
	const applied = await optional(() => db.getRow(marker));
	if (applied)
		assert.equal(
			applied.digest,
			mediaQuotaV1Digest,
			"media-quota-v1 digest differs",
		);
	for (const [tableId, indexes] of Object.entries(mediaQuotaV1Indexes))
		for (const i of indexes) {
			const index = { databaseId, tableId, key: i.key };
			if (!(await optional(() => db.getIndex(index)))) {
				assert(!applied, "Applied media-quota-v1 index missing");
				await db.createIndex({
					...index,
					columns: i.columns,
					type: TablesDBIndexType.Key,
				});
			}
			await waitFor(async () => (await db.getIndex(index)).status);
			const a = await db.getIndex(index);
			assert.equal(a.type, i.type, "media-quota-v1 index type drift");
			assert.deepEqual(a.columns, i.columns, "media-quota-v1 index drift");
		}
	if (!applied)
		await db.createRow({
			...marker,
			data: { digest: mediaQuotaV1Digest, appliedAt: new Date().toISOString() },
			permissions: [],
		});
	return { version: mediaQuotaV1Version, digest: mediaQuotaV1Digest };
}
