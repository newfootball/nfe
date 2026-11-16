import { expect, test } from "bun:test";
import { collectSuggestions } from "../src/lib/explore-suggestions";

type Row = { $id: string };
const rows = (from: number, count: number): Row[] =>
	Array.from({ length: count }, (_, i) => ({ $id: `u${from + i}` }));
function source(all: Row[], batchSize: number) {
	const pivots: (string | undefined)[] = [];
	return {
		pivots,
		fetchBatch: async (pivot: Row | undefined) => {
			pivots.push(pivot?.$id);
			const start = pivot ? all.findIndex((r) => r.$id === pivot.$id) + 1 : 0;
			return all.slice(start, start + batchSize);
		},
	};
}

test("keeps paging when a full batch is mostly filtered out", async () => {
	const all = rows(0, 30);
	const src = source(all, 10);
	const result = await collectSuggestions({
		fetchBatch: src.fetchBatch,
		keep: async (batch) => batch.filter((r) => Number(r.$id.slice(1)) >= 20),
		batchSize: 10,
		want: 5,
		maxBatches: 8,
	});
	expect(result.map((r) => r.$id)).toEqual(["u20", "u21", "u22", "u23", "u24"]);
	expect(src.pivots).toEqual([undefined, "u9", "u19"]);
});

test("pivots on the last raw row even when it was filtered out", async () => {
	const all = rows(0, 25);
	const src = source(all, 10);
	const result = await collectSuggestions({
		fetchBatch: src.fetchBatch,
		keep: async (batch) => batch.filter((r) => r.$id !== "u9"),
		batchSize: 10,
		want: 12,
		maxBatches: 8,
	});
	expect(new Set(result.map((r) => r.$id)).size).toBe(12);
	expect(src.pivots).toEqual([undefined, "u9"]);
});

test("stops when the raw batch is short", async () => {
	const src = source(rows(0, 4), 10);
	const result = await collectSuggestions({
		fetchBatch: src.fetchBatch,
		keep: async () => [],
		batchSize: 10,
		want: 5,
		maxBatches: 8,
	});
	expect(result).toEqual([]);
	expect(src.pivots).toEqual([undefined]);
});

test("reports capacity instead of a false empty result", async () => {
	const src = source(rows(0, 100), 10);
	await expect(
		collectSuggestions({
			fetchBatch: src.fetchBatch,
			keep: async () => [],
			batchSize: 10,
			want: 5,
			maxBatches: 3,
		}),
	).rejects.toThrow("Suggestion capacity reached");
	expect(src.pivots).toHaveLength(3);
});
