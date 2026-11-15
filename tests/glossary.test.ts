import { describe, expect, test } from "bun:test";
import { glossary, glossaryTerm, glossaryTermIds } from "../src/lib/legal";

describe("glossary terms", () => {
	test("fr and en groups stay aligned so a term resolves in both languages", () => {
		expect(glossary.en.groups.length).toBe(glossary.fr.groups.length);
		glossary.fr.groups.forEach((group, i) => {
			expect(glossary.en.groups[i]?.entries.length).toBe(group.entries.length);
		});
	});

	test("ids are unique and URL-safe within each language", () => {
		for (const locale of ["fr", "en"] as const) {
			const ids = glossaryTermIds(locale);
			expect(new Set(ids).size).toBe(ids.length);
			for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
		}
	});

	test("a term id from either language renders in the reader's language", () => {
		expect(glossaryTerm("en", "gardien")?.entry.id).toBe("goalkeeper");
		expect(glossaryTerm("fr", "goalkeeper")?.entry.id).toBe("gardien");
		expect(glossaryTerm("fr", "gardien")?.related).not.toContainEqual(
			expect.objectContaining({ id: "gardien" }),
		);
	});

	test("unknown ids resolve to nothing", () => {
		expect(glossaryTerm("fr", "unknown")).toBeNull();
	});
});
