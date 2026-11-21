import { describe, expect, test } from "bun:test";
import { glossary, legalDocuments } from "../src/lib/legal";
import { legalEntityConfig, missingLegalFields } from "../src/lib/legal/entity";
import { publicPageContent } from "../src/lib/public-page-content";

const placeholder =
	/\[[^\]]*\]|À COMPLÉTER|TO COMPLETE|\bTODO\b|\bnull\b|\bundefined\b/i;

function strings(value: unknown, path: string): [string, string][] {
	if (typeof value === "string") return [[path, value]];
	if (Array.isArray(value))
		return value.flatMap((item, i) => strings(item, `${path}[${i}]`));
	if (value !== null && typeof value === "object")
		return Object.entries(value).flatMap(([key, item]) =>
			strings(item, `${path}.${key}`),
		);
	return [];
}

const publicContent = {
	legalDocuments,
	publicPageContent,
	glossary,
};

describe("public page content", () => {
	test("renders no template placeholder in any locale", () => {
		const all = strings(publicContent, "");
		expect(all.length).toBeGreaterThan(100);
		const leaks = all.filter(([, text]) => placeholder.test(text));
		expect(leaks).toEqual([]);
	});
});

describe("legal entity config", () => {
	test("reports every null field as missing", () => {
		expect(
			missingLegalFields({
				...legalEntityConfig,
				companyName: "NFE SAS",
				host: { name: null, address: "1 rue", contact: null },
			}),
		).toContain("host.name");
	});

	test.todo("is complete: the owner must supply the publisher, host and mediator data (issue #108)", () => {
		expect(missingLegalFields()).toEqual([]);
	});
});
