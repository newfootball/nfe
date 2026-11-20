import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const lib = join(import.meta.dir, "../src/lib");
const sources = [
	...readdirSync(lib)
		.filter((file) => /(^|-)messages\.ts$/.test(file))
		.map((file) => join(lib, file)),
	join(lib, "public-page-content.ts"),
	join(lib, "legal/glossary.ts"),
	join(lib, "platform-pwa.ts"),
];
const FORMAL = /^(vous|votre|vos|veuillez)$/i;
const ALLOWED_EZ = new Set(["chez", "assez", "nez"]);

function strings(value: unknown): string[] {
	if (typeof value === "string") return [value];
	if (typeof value === "function") {
		const args = Array.from({ length: value.length }, () => "X");
		try {
			return strings(value(...args));
		} catch {
			return [];
		}
	}
	if (Array.isArray(value)) return value.flatMap(strings);
	if (value !== null && typeof value === "object")
		return Object.values(value).flatMap(strings);
	return [];
}

function formalWords(text: string): string[] {
	return (text.match(/\p{L}+/gu) ?? []).filter((word) => {
		const lower = word.toLowerCase();
		return (
			FORMAL.test(lower) || (lower.endsWith("ez") && !ALLOWED_EZ.has(lower))
		);
	});
}

describe("French copy uses the tu register", () => {
	for (const file of sources) {
		test(file.slice(lib.length + 1), async () => {
			const module = (await import(file)) as Record<string, unknown>;
			const french = Object.values(module).flatMap((value) => {
				if (value === null || typeof value !== "object") return [];
				return "fr" in value ? strings(value.fr) : [];
			});
			const offline =
				typeof module.offlineDocument === "string"
					? [module.offlineDocument.split('<section lang="en">')[0] ?? ""]
					: [];
			const offenders = [...french, ...offline].filter(
				(text) => formalWords(text).length > 0,
			);
			expect(offenders).toEqual([]);
		});
	}
});
