import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { assertNotProduction, productionReasons } from "../scripts/seed-guard";

const local = "http://127.0.0.1:19549/v1";

test("a loopback stack in a development shell may be seeded", () => {
	expect(productionReasons(local, {})).toEqual([]);
	expect(productionReasons("http://localhost:8080/v1", {})).toEqual([]);
	expect(() => assertNotProduction(local, { NODE_ENV: "test" })).not.toThrow();
});

test("the production Appwrite endpoint is refused", () => {
	expect(() =>
		assertNotProduction("https://appwrite.nfe-foot.com/v1", {}),
	).toThrow("endpoint appwrite.nfe-foot.com is production");
	expect(() => assertNotProduction("https://nfe-foot.com/v1", {})).toThrow(
		"production",
	);
});

test("any non-loopback or malformed endpoint is refused", () => {
	expect(() => assertNotProduction("https://cloud.appwrite.io/v1", {})).toThrow(
		"not a loopback stack",
	);
	expect(() => assertNotProduction("not a url", {})).toThrow("not a valid URL");
});

test("production markers in the environment are refused even for a loopback stack", () => {
	expect(() => assertNotProduction(local, { NODE_ENV: "production" })).toThrow(
		"NODE_ENV is production",
	);
	expect(() =>
		assertNotProduction(local, {
			START_APPWRITE_ENDPOINT: "https://appwrite.nfe-foot.com/v1",
		}),
	).toThrow("START_APPWRITE_ENDPOINT targets appwrite.nfe-foot.com");
	expect(() =>
		assertNotProduction(local, { COOLIFY_FQDN: "nfe-foot.com" }),
	).toThrow("COOLIFY_FQDN is set");
	expect(
		productionReasons(local, {
			START_APPWRITE_ENDPOINT: "http://127.0.0.1:19549/v1",
		}),
	).toEqual([]);
});

test("every seed bootstrap calls the production guard before writing", async () => {
	const root = resolve(import.meta.dir, "..");
	const scripts = (await readdir(`${root}/scripts`))
		.filter((name) => name.endsWith("-bootstrap.ts"))
		.map((name) => `scripts/${name}`);
	expect(scripts.length).toBeGreaterThan(10);
	for (const file of [...scripts, "tools/appwrite-schema/bootstrap.mts"]) {
		const source = await readFile(`${root}/${file}`, "utf8");
		const body = source.slice(
			source.search(/export async function bootstrap\w*\(/),
		);
		expect(
			body.search(/\n\tassertNotProduction\(endpoint\);/),
			`${file} must call assertNotProduction first`,
		).toBeGreaterThan(0);
		expect(body.indexOf("assertNotProduction(endpoint)")).toBeLessThan(
			body.indexOf("fetch("),
		);
	}
});

test("every fixture script seeds only through a guarded bootstrap", async () => {
	const root = resolve(import.meta.dir, "..");
	const fixtures = (await readdir(`${root}/scripts`)).filter((name) =>
		name.endsWith("-fixtures.ts"),
	);
	expect(fixtures.length).toBeGreaterThan(5);
	for (const name of fixtures) {
		const source = await readFile(`${root}/scripts/${name}`, "utf8");
		expect(source, name).toMatch(/from "\.\/[\w-]+-bootstrap"/);
		expect(source, name).toMatch(/await bootstrap\w*\(\)/);
	}
});
