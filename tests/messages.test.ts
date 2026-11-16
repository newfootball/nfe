import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const lib = join(root, "src/lib");
const dictionaryFiles = [
	...readdirSync(lib)
		.filter((file) => /(^|-)messages\.ts$/.test(file))
		.map((file) => join(lib, file)),
	join(lib, "legal/index.ts"),
];

type Shape = string | { [key: string]: Shape } | Shape[];

function shape(value: unknown): Shape {
	if (typeof value === "function") return `function/${value.length}`;
	if (Array.isArray(value)) return value.map(shape);
	if (value !== null && typeof value === "object")
		return Object.fromEntries(
			Object.keys(value)
				.sort()
				.map((key) => [key, shape((value as Record<string, unknown>)[key])]),
		);
	return typeof value;
}

function isLocalized(value: unknown): value is { fr: unknown; en: unknown } {
	if (value === null || typeof value !== "object") return false;
	const keys = Object.keys(value).sort();
	return keys.length === 2 && keys[0] === "en" && keys[1] === "fr";
}

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sources(path);
		return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
			? [path]
			: [];
	});
}

describe("message dictionaries", () => {
	test("every dictionary file is found", () => {
		expect(dictionaryFiles.length).toBeGreaterThan(10);
		expect(dictionaryFiles).toContain(join(lib, "messages.ts"));
	});

	for (const file of dictionaryFiles) {
		test(`${relative(root, file)} keeps fr and en keys aligned`, async () => {
			const module = (await import(file)) as Record<string, unknown>;
			const dictionaries = Object.entries(module).filter(([, value]) =>
				isLocalized(value),
			);
			expect(dictionaries.length).toBeGreaterThan(0);
			for (const [name, value] of dictionaries) {
				const { fr, en } = value as { fr: unknown; en: unknown };
				expect({ name, shape: shape(en) }).toEqual({ name, shape: shape(fr) });
			}
		});
	}

	test("components and routes take strings from a dictionary", () => {
		const offenders = [
			...sources(join(root, "src/components")),
			...sources(join(root, "src/routes")),
		].flatMap((file) => {
			const text = readFileSync(file, "utf8");
			const found = [
				/locale\s*===\s*"(?:fr|en)"\s*\?\s*["'`]/,
				/^\s*(?:fr|en):\s*[{"']/m,
			].filter((pattern) => pattern.test(text));
			return found.length ? [relative(root, file)] : [];
		});
		expect(offenders).toEqual([]);
	});
});
