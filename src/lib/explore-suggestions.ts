export type SuggestionSource<Row extends { $id: string }> = {
	fetchBatch: (pivot: Row | undefined) => Promise<Row[]>;
	keep: (rows: Row[]) => Promise<Row[]>;
	batchSize: number;
	want: number;
	maxBatches: number;
};
// The exit test reads the raw batch: a short raw batch means the source is
// exhausted, while a short filtered batch only means some rows were dropped.
export async function collectSuggestions<Row extends { $id: string }>({
	fetchBatch,
	keep,
	batchSize,
	want,
	maxBatches,
}: SuggestionSource<Row>): Promise<Row[]> {
	const results: Row[] = [];
	let pivot: Row | undefined;
	for (let batch = 0; batch < maxBatches; batch++) {
		const raw = await fetchBatch(pivot);
		const kept = raw.length ? await keep(raw) : [];
		results.push(...kept.slice(0, want - results.length));
		if (results.length === want || raw.length < batchSize) return results;
		pivot = raw.at(-1);
	}
	throw new Error("Suggestion capacity reached");
}
