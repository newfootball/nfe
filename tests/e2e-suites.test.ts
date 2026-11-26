import { describe, expect, test } from "bun:test";
import pkg from "../package.json";
import {
	type E2eSuite,
	e2eSuiteNames,
	e2eSuites,
	selectedSuites,
} from "../scripts/e2e-suites";
import { reduceCompose } from "../scripts/local-stack";
import { localStacks, stackHostPorts } from "../scripts/local-stacks";
import { staleScripts } from "../scripts/package-scripts";

const suites = Object.entries(e2eSuites) as [string, E2eSuite][];
const stacks = Object.values(localStacks);

describe("e2e suites", () => {
	test("each local suite owns its frontend port unless it depends on the owner", () => {
		const owners = new Map<number, string>();
		for (const [name, suite] of suites) {
			if (suite.port === undefined) continue;
			const owner = owners.get(suite.port);
			if (owner) expect(suite.dependencies ?? []).toContain(owner);
			else owners.set(suite.port, name);
		}
	});

	test("stack host ports and subnets never collide", () => {
		const ports = stacks.flatMap(stackHostPorts);
		expect(new Set(ports).size).toBe(ports.length);
		const subnets = stacks.map((stack) => stack.subnet);
		expect(new Set(subnets).size).toBe(subnets.length);
		const projects = stacks.map((stack) => stack.project);
		expect(new Set(projects).size).toBe(projects.length);
		const suitePorts = suites.map(([, suite]) => suite.port);
		for (const port of ports) expect(suitePorts).not.toContain(port);
	});

	test("stack frontend ports match the suite that serves them", () => {
		for (const stack of stacks) {
			if (!stack.frontendPort) continue;
			const users = suites.filter(([, suite]) => suite.stack === stack.name);
			expect(users.length).toBeGreaterThan(0);
			for (const [, suite] of users)
				expect(suite.port).toBe(stack.frontendPort);
		}
	});

	test("selects suites by name, wildcard and dependency", () => {
		expect(selectedSuites(["test"])).toEqual([]);
		expect(selectedSuites(["test", "--project", "feed"])).toEqual(["feed"]);
		expect(selectedSuites(["test", "--project=smoke"])).toEqual(["smoke"]);
		expect(selectedSuites(["test", "--project", "media-ui"])).toEqual([
			"media",
			"media-ui",
		]);
		expect(
			selectedSuites(["test", "x.pw.ts", "--project", "post-*", "follow"]),
		).toEqual(["post-lifecycle", "follow", "post-text"]);
		expect(selectedSuites(["test", "--project", "production*"])).toEqual([
			"production",
			"production-pwa",
		]);
	});

	test("the safety suite runs on its own stack in CI", async () => {
		expect(e2eSuites.safety).toMatchObject({
			testMatch: "safety.pw.ts",
			stack: "safety",
		});
		expect(e2eSuites.safety.port).toBe(localStacks.safety.frontendPort);
		const ci = await Bun.file(
			`${import.meta.dir}/../.github/workflows/ci.yml`,
		).text();
		expect(ci).toContain("run: bun run safety:proof");
	});

	test("every suite matches at least one spec file", async () => {
		const files = await Array.fromAsync(
			new Bun.Glob("*.pw.ts").scan(`${import.meta.dir}`),
		);
		for (const name of e2eSuiteNames) {
			const patterns = [e2eSuites[name].testMatch].flat();
			const matched = files.filter((file) =>
				patterns.some((pattern) => new Bun.Glob(pattern).match(file)),
			);
			expect(matched.length, name).toBeGreaterThan(0);
		}
	});
});

describe("package scripts", () => {
	test("are generated from the suite and stack registries", () => {
		expect(staleScripts(pkg.scripts)).toEqual([]);
	});
});

describe("reduceCompose", () => {
	const service = () => ({
		image: "upstream",
		container_name: "x",
		volumes: ["data:/data"],
		healthcheck: { test: ["CMD", "true"] },
	});
	const upstream = () => ({
		services: Object.fromEntries(
			[
				"appwrite",
				"appwrite-worker-databases",
				"appwrite-worker-deletes",
				"appwrite-worker-mails",
				"redis",
				"postgresql",
				"appwrite-geo",
			].map((name) => [name, service()]),
		),
	});

	test("keeps the core services on the stack subnet and port", () => {
		const compose = reduceCompose(localStacks.feed, upstream());
		expect(compose.name).toBe("nfe-feed-54");
		expect(Object.keys(compose.services).sort()).toEqual(
			[
				"appwrite",
				"appwrite-geo",
				"appwrite-worker-databases",
				"appwrite-worker-deletes",
				"auth-state",
				"postgresql",
				"redis",
			].sort(),
		);
		expect(compose.services.appwrite?.ports).toEqual(["127.0.0.1:19564:80"]);
		expect(compose.networks.probe.ipam.config[0]?.subnet).toBe(
			"10.245.64.0/24",
		);
	});

	test("adds mail and auth-state services when configured", () => {
		const compose = reduceCompose(localStacks.recovery, upstream());
		expect(compose.services.mailpit?.ports).toEqual(["127.0.0.1:18052:8025"]);
		expect(compose.services["auth-state"]?.ports).toEqual([
			"127.0.0.1:19652:6379",
		]);
		expect(compose.services["appwrite-worker-mails"]).toBeDefined();
	});

	test("rejects host bind mounts", () => {
		const source = upstream();
		(source.services.redis as { volumes: string[] }).volumes = ["./x:/x"];
		expect(() => reduceCompose(localStacks.feed, source)).toThrow(
			"Unexpected host bind",
		);
	});
});
