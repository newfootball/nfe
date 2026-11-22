import { describe, expect, test } from "bun:test";
import {
	accountIds,
	accountLabel,
	accountNames,
	accountRef,
} from "../src/lib/admin-names";

describe("admin account names", () => {
	test("collects each referenced account once and skips missing references", () => {
		expect(accountIds(["a", "b", null, "a", undefined, ""])).toEqual([
			"a",
			"b",
		]);
		expect(accountIds([])).toEqual([]);
	});
	test("keeps a found profile without a name apart from a deleted one", () => {
		const names = accountNames([
			{ $id: "a", name: "Kylian" },
			{ $id: "b", name: null },
			{ $id: "c", name: "  " },
		]);
		expect(accountRef(names, "a")).toEqual({
			id: "a",
			name: "Kylian",
			found: true,
		});
		expect(accountRef(names, "b")).toEqual({
			id: "b",
			name: null,
			found: true,
		});
		expect(accountRef(names, "c").name).toBeNull();
		expect(accountRef(names, "gone")).toEqual({
			id: "gone",
			name: null,
			found: false,
		});
	});
	test("shows the name, then the incomplete label, and the ID only for a deleted profile", () => {
		const names = accountNames([
			{ $id: "a", name: "Kylian" },
			{ $id: "b", name: null },
		]);
		expect(accountLabel(accountRef(names, "a"), "Incomplete")).toBe("Kylian");
		expect(accountLabel(accountRef(names, "b"), "Incomplete")).toBe(
			"Incomplete",
		);
		expect(accountLabel(accountRef(names, "gone"), "Incomplete")).toBe("gone");
	});
});
