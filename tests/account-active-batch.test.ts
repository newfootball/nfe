import { expect, test } from "bun:test";
import type { TablesDB } from "node-appwrite";
import { activeAccountsWith } from "../src/lib/account-lifecycle-anchor.server";

function fakeDb(states: Record<string, string>) {
	const calls: string[][] = [];
	const db = {
		listRows: async ({ queries }: { queries: string[] }) => {
			const equal = queries
				.map((q) => JSON.parse(q))
				.find((q) => q.method === "equal" && q.attribute === "$id");
			const ids: string[] = equal.values;
			calls.push(ids);
			return {
				rows: ids
					.filter((id) => id in states)
					.map((id) => ({ $id: id, state: states[id] })),
			};
		},
	} as unknown as Pick<TablesDB, "listRows">;
	return { db, calls };
}

test("one batched query resolves every author of a page", async () => {
	const { db, calls } = fakeDb({ a: "ACTIVE", b: "PREPARING" });
	const active = await activeAccountsWith(db, "db", ["a", "b", "c", "a"]);
	expect([...active].sort()).toEqual(["a", "c"]);
	expect(calls).toEqual([["a", "b", "c"]]);
});

test("large id sets are chunked within the query value limit", async () => {
	const ids = Array.from({ length: 250 }, (_, i) => `u${i}`);
	const { db, calls } = fakeDb({ u120: "DELETED" });
	const active = await activeAccountsWith(db, "db", ids);
	expect(active.size).toBe(249);
	expect(active.has("u120")).toBe(false);
	expect(calls.map((c) => c.length)).toEqual([100, 100, 50]);
});
