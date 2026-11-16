import { describe, expect, test } from "bun:test";
import type { TablesDB } from "node-appwrite";
import {
	mediaQuotaV1Digest,
	mediaQuotaV1Version,
	provisionMediaQuotaV1,
} from "../tools/appwrite-schema/media-quota-v1.mts";
import {
	mediaV3Digest,
	mediaV3Tables,
	mediaV3Version,
} from "../tools/appwrite-schema/media-v3-contract.mts";

function fakeDb(rows: Record<string, { digest: string }>) {
	const indexes = new Map<string, { key: string; columns: string[] }>();
	const created: string[] = [];
	const missing = () => Object.assign(new Error("missing"), { code: 404 });
	const db = {
		getRow: async ({ rowId }: { rowId: string }) => {
			const row = rows[rowId];
			if (!row) throw missing();
			return row;
		},
		createRow: async ({
			rowId,
			data,
		}: {
			rowId: string;
			data: { digest: string };
		}) => {
			rows[rowId] = data;
		},
		getIndex: async ({ tableId, key }: { tableId: string; key: string }) => {
			const i = indexes.get(`${tableId}/${key}`);
			if (!i) throw missing();
			return { ...i, type: "key", status: "available" };
		},
		createIndex: async (i: {
			tableId: string;
			key: string;
			columns: string[];
		}) => {
			created.push(`${i.tableId}/${i.key}`);
			indexes.set(`${i.tableId}/${i.key}`, i);
		},
	};
	return { db: db as unknown as TablesDB, rows, indexes, created };
}

describe("media-quota-v1 schema", () => {
	test("adds an ownerId+createdAt index without touching the v3 manifest", async () => {
		const v3 = JSON.stringify(mediaV3Tables);
		const f = fakeDb({ [mediaV3Version]: { digest: mediaV3Digest } });
		await provisionMediaQuotaV1(f.db, "db");
		expect(f.created).toEqual(["media_assets/owner_created"]);
		expect(f.indexes.get("media_assets/owner_created")?.columns).toEqual([
			"ownerId",
			"createdAt",
		]);
		expect(f.rows[mediaQuotaV1Version]?.digest).toBe(mediaQuotaV1Digest);
		await provisionMediaQuotaV1(f.db, "db");
		expect(f.created).toHaveLength(1);
		expect(JSON.stringify(mediaV3Tables)).toBe(v3);
	});
	test("refuses drift and missing prerequisites", async () => {
		await expect(provisionMediaQuotaV1(fakeDb({}).db, "db")).rejects.toThrow();
		const applied = fakeDb({
			[mediaV3Version]: { digest: mediaV3Digest },
			[mediaQuotaV1Version]: { digest: mediaQuotaV1Digest },
		});
		await expect(provisionMediaQuotaV1(applied.db, "db")).rejects.toThrow(
			"Applied media-quota-v1 index missing",
		);
	});
});
