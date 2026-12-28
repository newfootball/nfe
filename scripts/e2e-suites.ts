import type {
	PlaywrightTestOptions,
	PlaywrightWorkerOptions,
} from "@playwright/test";
import type { LocalStackName } from "./local-stacks";

type Use = Partial<PlaywrightTestOptions & PlaywrightWorkerOptions>;

export type E2eSuite = {
	testMatch: string | string[];
	port?: number;
	stack?: LocalStackName;
	webServer?: boolean;
	parallel?: boolean;
	remote?: boolean;
	timeout?: number;
	dependencies?: string[];
	grepEnv?: string;
	use?: Use;
};

const noArtifacts: Use = { trace: "off", screenshot: "off", video: "off" };
const analyticsHost = "umami.msadawaheri.fr";
export const blockAnalytics: Use = {
	launchOptions: {
		args: [`--host-resolver-rules=MAP ${analyticsHost} ~NOTFOUND`],
	},
};
const smokePort = Number(process.env.START_SMOKE_PORT ?? "3501");

const definitions = {
	smoke: {
		testMatch: ["shell.pw.ts", "public-pages.pw.ts"],
		port: smokePort,
		webServer: true,
		parallel: true,
	},
	platform: { testMatch: "platform.pw.ts", port: 3572, webServer: true },
	"platform-auth": {
		testMatch: "platform-auth.pw.ts",
		port: 3573,
		stack: "auth",
		webServer: true,
	},
	auth: {
		testMatch: "auth.pw.ts",
		port: 3511,
		stack: "auth",
		timeout: 180_000,
	},
	profile: {
		testMatch: "profile.pw.ts",
		port: 3513,
		stack: "profile",
		timeout: 240_000,
		use: { actionTimeout: 10_000 },
	},
	recovery: {
		testMatch: "recovery.pw.ts",
		port: 3522,
		stack: "recovery",
		timeout: 180_000,
		use: noArtifacts,
	},
	feed: {
		testMatch: "feed.pw.ts",
		port: 3554,
		stack: "feed",
		timeout: 240_000,
		use: { actionTimeout: 10_000, serviceWorkers: "block" },
	},
	media: {
		testMatch: "media.pw.ts",
		port: 3555,
		stack: "media",
		timeout: 240_000,
		use: {
			channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
			actionTimeout: 15_000,
			...noArtifacts,
		},
	},
	"media-ui": {
		testMatch: "media-ui.pw.ts",
		port: 3555,
		stack: "media",
		timeout: 240_000,
		dependencies: ["media"],
		grepEnv: "NFE_MEDIA_UI_GREP",
		use: {
			channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
			actionTimeout: 15_000,
			...noArtifacts,
		},
	},
	"post-lifecycle": {
		testMatch: "post-lifecycle.pw.ts",
		port: 3556,
		stack: "post-lifecycle",
		timeout: 240_000,
		use: {
			channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
			...noArtifacts,
		},
	},
	follow: {
		testMatch: "follow.pw.ts",
		port: 3570,
		stack: "follow",
		timeout: 180_000,
		use: { actionTimeout: 10_000 },
	},
	interactions: {
		testMatch: "interactions.pw.ts",
		port: 3571,
		stack: "interactions",
		timeout: 300_000,
		use: { actionTimeout: 10_000 },
	},
	moderation: {
		testMatch: "moderation.pw.ts",
		port: 3574,
		stack: "moderation",
		timeout: 300_000,
		use: { actionTimeout: 10_000, serviceWorkers: "block" },
	},
	"account-deletion": {
		testMatch: "account-deletion.pw.ts",
		port: 3575,
		stack: "moderation",
		timeout: 300_000,
		use: { actionTimeout: 10_000, serviceWorkers: "block" },
	},
	"post-text": {
		testMatch: "post-text.pw.ts",
		port: 3577,
		stack: "post-text",
		timeout: 120_000,
		use: { actionTimeout: 10_000 },
	},
	notifications: {
		testMatch: "notifications.pw.ts",
		port: 3588,
		stack: "notification",
		timeout: 300_000,
		use: { actionTimeout: 10_000, timezoneId: "America/New_York" },
	},
	messaging: {
		testMatch: "messaging.pw.ts",
		port: 3590,
		stack: "messaging",
		timeout: 120_000,
		use: { actionTimeout: 10_000 },
	},
	safety: {
		testMatch: "safety.pw.ts",
		port: 3592,
		stack: "safety",
		timeout: 300_000,
		use: {
			actionTimeout: 10_000,
			navigationTimeout: 30_000,
			serviceWorkers: "block",
			trace: "retain-on-failure",
		},
	},
	production: { testMatch: "production.pw.ts", remote: true },
	"production-pwa": { testMatch: "production-*.pw.ts", remote: true },
} satisfies Record<string, E2eSuite>;

export type E2eSuiteName = keyof typeof definitions;

export const e2eSuites: Record<E2eSuiteName, E2eSuite> = definitions;

export function suiteOrigin(name: E2eSuiteName) {
	const suite: E2eSuite = e2eSuites[name];
	if (suite.remote) return process.env.SMOKE_ORIGIN ?? "https://nfe-foot.com";
	if (!suite.port) throw new Error(`Suite ${name} has no port`);
	return `http://127.0.0.1:${suite.port}`;
}

export function suitePort(name: E2eSuiteName) {
	const port = e2eSuites[name].port;
	if (!port) throw new Error(`Suite ${name} has no port`);
	return port;
}

export const e2eSuiteNames = Object.keys(e2eSuites) as E2eSuiteName[];

export function selectedSuites(argv: string[]) {
	const patterns: RegExp[] = [];
	const add = (value: string) =>
		patterns.push(
			new RegExp(
				`^${value.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`,
				"i",
			),
		);
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i] as string;
		if (arg.startsWith("--project=")) add(arg.slice(10));
		else if (arg === "--project")
			while (argv[i + 1] && !argv[i + 1]?.startsWith("-"))
				add(argv[++i] as string);
	}
	const chosen = new Set(
		e2eSuiteNames.filter((name) => patterns.some((p) => p.test(name))),
	);
	for (const name of [...chosen])
		for (const dependency of (e2eSuites[name] as E2eSuite).dependencies ?? [])
			chosen.add(dependency as E2eSuiteName);
	return e2eSuiteNames.filter((name) => chosen.has(name));
}
