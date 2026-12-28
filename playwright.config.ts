import { defineConfig } from "@playwright/test";
import {
	blockAnalytics,
	type E2eSuite,
	type E2eSuiteName,
	e2eSuiteNames,
	e2eSuites,
	selectedSuites,
	suiteOrigin,
} from "./scripts/e2e-suites";

const command = process.argv.slice(2);
const selected = selectedSuites(command);
if (
	command.includes("test") &&
	!command.includes("--list") &&
	selected.length === 0
)
	throw new Error(
		`Select a suite with --project <name> (${e2eSuiteNames.join(", ")}); see docs/e2e.md.`,
	);

function project(name: E2eSuiteName) {
	const suite: E2eSuite = e2eSuites[name];
	const grep = suite.grepEnv ? process.env[suite.grepEnv] : undefined;
	return {
		name,
		testMatch: suite.testMatch,
		timeout: suite.timeout,
		workers: suite.parallel ? undefined : 1,
		retries: 0,
		dependencies: suite.dependencies,
		grep: grep ? new RegExp(grep) : undefined,
		use: {
			baseURL: suiteOrigin(name),
			headless: true,
			channel: process.env.PLAYWRIGHT_CHANNEL,
			...(suite.remote ? {} : blockAnalytics),
			...suite.use,
		},
	};
}

export default defineConfig({
	testDir: "./tests",
	projects: e2eSuiteNames.map(project),
	webServer: selected
		.filter((name) => (e2eSuites[name] as E2eSuite).webServer)
		.map((name) => ({
			command: "bun run start",
			url: `${suiteOrigin(name)}/fr`,
			reuseExistingServer: false,
			env: { NODE_ENV: "production", PORT: String(e2eSuites[name].port) },
		})),
});
