import { afterEach, expect, test } from "bun:test";
import { lstat, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runtimeConfig } from "../scripts/local-runtime";
import {
	type Credentials,
	upgradeCredentials,
} from "../scripts/local-runtime-bootstrap";
import {
	linkIdentity,
	linkLocalPlayer,
	localGoogleEnv,
	parseGoogleClient,
	registryPath,
} from "../scripts/local-runtime-google";
import {
	createPrivate,
	makeCompose,
	privateDirectory,
	readPrivate,
	redisPort,
	upgradeComposeRedis,
} from "../scripts/local-runtime-state";
import { resolveSubject } from "../src/lib/oauth-registry";

const directories: string[] = [];
afterEach(async () => {
	for (const path of directories.splice(0))
		await rm(path, { recursive: true, force: true });
});
async function stateDirectory() {
	const root = await mkdtemp(resolve(tmpdir(), "nfe-local-google-"));
	directories.push(root);
	const directory = `${root}/.local-runtime`;
	await privateDirectory(directory);
	return { root, directory };
}
const client = {
	id: "synthetic-client.apps.googleusercontent.com",
	secret: "synthetic-client-secret",
};
const envText = `# unrelated\nOTHER=1\nSTART_GOOGLE_CLIENT_ID=${client.id}\nexport START_GOOGLE_CLIENT_SECRET="${client.secret}"\n`;
async function provisioned(broker = "synthetic-broker", published = true) {
	const { root, directory } = await stateDirectory();
	await createPrivate(`${directory}/credentials.json`, {
		session: "synthetic-session",
		...(broker ? { broker } : {}),
	});
	const compose = makeCompose();
	if (!published) Reflect.deleteProperty(compose.services.redis ?? {}, "ports");
	await createPrivate(`${directory}/compose.json`, compose);
	await createPrivate(`${directory}/fixture.json`, { id: "local-player" });
	return { root, directory, envFile: `${root}/.env.local` };
}

test("Google client parsing reads only the two keys and refuses half or malformed configs", () => {
	expect(parseGoogleClient("")).toBeNull();
	expect(parseGoogleClient("OTHER=1\n# START_GOOGLE_CLIENT_ID=x")).toBeNull();
	expect(parseGoogleClient(envText)).toEqual(client);
	expect(() =>
		parseGoogleClient(`START_GOOGLE_CLIENT_ID=${client.id}`),
	).toThrow("both");
	expect(() =>
		parseGoogleClient(`${envText}START_GOOGLE_CLIENT_ID=${client.id}\n`),
	).toThrow("more than once");
	expect(() =>
		parseGoogleClient(
			"START_GOOGLE_CLIENT_ID=not-google\nSTART_GOOGLE_CLIENT_SECRET=x",
		),
	).toThrow("malformed");
});

test("Google stays off without a .env.local Google client", async () => {
	const { directory, envFile } = await provisioned();
	expect(await localGoogleEnv({ envFile, directory })).toEqual({});
	await Bun.write(envFile, "OTHER=1\n");
	expect(await localGoogleEnv({ envFile, directory })).toEqual({});
	expect(await Bun.file(registryPath(directory)).exists()).toBe(false);
});

test(".env.local Google client enables the explicit launch env and a private registry", async () => {
	const { directory, envFile } = await provisioned();
	await Bun.write(envFile, envText);
	const env = await localGoogleEnv({ envFile, directory });
	expect(env).toEqual({
		START_GOOGLE_ENABLED: "true",
		START_GOOGLE_CLIENT_ID: client.id,
		START_GOOGLE_CLIENT_SECRET: client.secret,
		START_OAUTH_BROKER_KEY: "synthetic-broker",
		START_OAUTH_REDIS_URL: "redis://127.0.0.1:18465/1",
		START_OAUTH_REGISTRY_PATH: registryPath(directory),
	});
	expect((await lstat(registryPath(directory))).mode & 0o777).toBe(0o600);
	expect(await readPrivate(registryPath(directory))).toMatchObject({
		version: 1,
		identities: [],
	});
});

test("enabled Google refuses missing broker key, unpublished Redis and symlinked env", async () => {
	const missingBroker = await provisioned("");
	await Bun.write(missingBroker.envFile, envText);
	await expect(localGoogleEnv(missingBroker)).rejects.toThrow("broker");
	const unpublished = await provisioned("synthetic-broker", false);
	await Bun.write(unpublished.envFile, envText);
	await expect(localGoogleEnv(unpublished)).rejects.toThrow("Redis");
	const linked = await provisioned();
	await Bun.write(`${linked.root}/elsewhere`, envText);
	await symlink(`${linked.root}/elsewhere`, linked.envFile);
	await expect(localGoogleEnv(linked)).rejects.toThrow("regular file");
});

test("persisted runtime config still rejects Google and OAuth settings", async () => {
	const { directory } = await stateDirectory();
	const base = {
		START_APPWRITE_ENDPOINT: "http://127.0.0.1:18464/v1",
		START_APP_ORIGIN: "http://127.0.0.1:3564",
		PORT: "3564",
		START_LOCAL_RUNTIME: "1",
	};
	await createPrivate(`${directory}/ok.json`, base);
	expect(await runtimeConfig(`${directory}/ok.json`)).toEqual(base);
	for (const [name, key] of [
		["google", "START_GOOGLE_CLIENT_SECRET"],
		["enabled", "START_GOOGLE_ENABLED"],
		["oauth", "START_OAUTH_BROKER_KEY"],
	] as const) {
		const path = `${directory}/${name}.json`;
		await createPrivate(path, { ...base, [key]: "synthetic" });
		await expect(runtimeConfig(path)).rejects.toThrow("unsupported");
	}
});

test("registry link is idempotent, refuses ambiguity and resolves in the app", async () => {
	const { directory } = await provisioned();
	expect(await linkLocalPlayer("1234567890", directory)).toEqual({
		userId: "local-player",
		changed: true,
	});
	const bytes = await readFile(registryPath(directory));
	expect(await linkLocalPlayer("1234567890", directory)).toEqual({
		userId: "local-player",
		changed: false,
	});
	expect(await readFile(registryPath(directory))).toEqual(bytes);
	await expect(linkLocalPlayer("999", directory)).rejects.toThrow(
		"already linked",
	);
	await expect(linkLocalPlayer("bad subject", directory)).rejects.toThrow();
	const registry = await readPrivate(registryPath(directory));
	expect(resolveSubject(registry, "1234567890", null)).toBe("local-player");
	expect(() => resolveSubject(registry, "999", null)).toThrow();
	expect(() =>
		linkIdentity(
			registry as Parameters<typeof linkIdentity>[0],
			"1234567890",
			"other-user",
		),
	).toThrow("another user");
});

test("saved compose gains only the loopback Redis port; drift is refused", () => {
	const current = makeCompose();
	expect(current.services.redis?.ports).toEqual(redisPort);
	expect(upgradeComposeRedis(current)).toBeUndefined();
	const legacy = structuredClone(current);
	Reflect.deleteProperty(legacy.services.redis ?? {}, "ports");
	const upgraded = upgradeComposeRedis(legacy);
	expect(upgraded?.services.redis?.ports).toEqual(["127.0.0.1:18465:6379"]);
	expect({
		...upgraded,
		services: { ...upgraded?.services, redis: {} },
	}).toEqual({ ...legacy, services: { ...legacy.services, redis: {} } });
	const drifted = structuredClone(legacy);
	(drifted.services.redis as Record<string, unknown>).command = ["other"];
	expect(() => upgradeComposeRedis(drifted)).toThrow("differs");
	const exposed = structuredClone(current);
	(exposed.services.redis as Record<string, unknown>).ports = ["6379:6379"];
	expect(() => upgradeComposeRedis(exposed)).toThrow("differ");
});

test("existing credentials gain the broker key once and refuse key drift", async () => {
	const { directory } = await stateDirectory();
	const path = `${directory}/credentials.json`;
	const saved = {
		project: "nfe-local",
		session: "synthetic-session",
		lifecycle: "synthetic-lifecycle",
		account: "synthetic-account",
	} as Credentials;
	await createPrivate(path, saved);
	const created: string[] = [];
	const keys: Record<string, string> = {
		lifecycle: "synthetic-lifecycle",
		account: "synthetic-account",
		broker: "synthetic-broker",
	};
	const keyFor = async (name: string, createMissing = true) => {
		if (createMissing && name === "broker") created.push(name);
		return keys[name] as string;
	};
	const upgraded = await upgradeCredentials(path, saved, keyFor);
	expect(upgraded.broker).toBe("synthetic-broker");
	expect(created).toEqual(["broker"]);
	expect(await readPrivate<Credentials>(path)).toEqual({
		...saved,
		broker: "synthetic-broker",
	});
	await upgradeCredentials(path, upgraded, keyFor);
	expect(created).toEqual(["broker"]);
	keys.broker = "replaced";
	await expect(upgradeCredentials(path, upgraded, keyFor)).rejects.toThrow(
		"broker key differs",
	);
});
