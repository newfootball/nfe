import { afterEach, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { AppwriteException } from "node-appwrite";
import { runtimeConfig } from "../scripts/local-runtime";
import {
	type Credentials,
	upgradeCredentials,
} from "../scripts/local-runtime-bootstrap";
import {
	linkLocalPlayer,
	localGoogleEnv,
	parseGoogleClient,
} from "../scripts/local-runtime-google";
import {
	createPrivate,
	makeCompose,
	privateDirectory,
	readPrivate,
	redisPort,
	upgradeComposeRedis,
} from "../scripts/local-runtime-state";
import {
	accountLookup,
	type IdentityStore,
	importRegistry,
	orphanAccounts,
	readRegistry,
	unknownAccounts,
} from "../scripts/oauth-identity-migrate";
import { mappedUser } from "../src/lib/oauth-broker-policy";
import type { LinkedIdentity } from "../src/lib/oauth-identity-policy";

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
async function provisioned(
	broker = "synthetic-broker",
	published = true,
	provisioner = "synthetic-provisioner",
) {
	const { root, directory } = await stateDirectory();
	await createPrivate(`${directory}/credentials.json`, {
		session: "synthetic-session",
		...(broker ? { broker } : {}),
		...(provisioner ? { provisioner } : {}),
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
});

test(".env.local Google client enables the explicit launch env without a registry file", async () => {
	const { directory, envFile } = await provisioned();
	await Bun.write(envFile, envText);
	const env = await localGoogleEnv({ envFile, directory });
	expect(env).toEqual({
		START_GOOGLE_ENABLED: "true",
		START_GOOGLE_CLIENT_ID: client.id,
		START_GOOGLE_CLIENT_SECRET: client.secret,
		START_OAUTH_BROKER_KEY: "synthetic-broker",
		START_OAUTH_PROVISIONER_KEY: "synthetic-provisioner",
		START_OAUTH_REDIS_URL: "redis://127.0.0.1:18465/1",
	});
	expect(await Bun.file(`${directory}/oauth-registry.json`).exists()).toBe(
		false,
	);
});

test("enabled Google refuses missing or shared keys, unpublished Redis and symlinked env", async () => {
	const missingBroker = await provisioned("");
	await Bun.write(missingBroker.envFile, envText);
	await expect(localGoogleEnv(missingBroker)).rejects.toThrow("broker");
	for (const provisioner of ["", "synthetic-broker", "synthetic-session"]) {
		const shared = await provisioned("synthetic-broker", true, provisioner);
		await Bun.write(shared.envFile, envText);
		await expect(localGoogleEnv(shared)).rejects.toThrow("provisioner");
	}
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

function memoryStore(rows: LinkedIdentity[] = [], gone: string[] = []) {
	const store: IdentityStore = {
		accountExists: async (userId) => !gone.includes(userId),
		bySubject: async (subject) =>
			rows.find((row) => row.subject === subject) ?? null,
		byUser: async (userId) => rows.find((row) => row.userId === userId) ?? null,
		attach: async (item) => {
			rows.push(item);
		},
	};
	return { rows, store };
}
const stored = (rows: LinkedIdentity[]) =>
	rows.map((row) => ({
		...row,
		$id: row.userId,
		issuer: "https://accounts.google.com",
		provider: "google",
	}));

test("local link is idempotent, refuses ambiguity and resolves in the app", async () => {
	const { directory } = await provisioned();
	const { rows, store } = memoryStore();
	expect(await linkLocalPlayer("1234567890", directory, store)).toEqual({
		userId: "local-player",
		changed: true,
	});
	expect(await linkLocalPlayer("1234567890", directory, store)).toEqual({
		userId: "local-player",
		changed: false,
	});
	expect(rows).toEqual([{ subject: "1234567890", userId: "local-player" }]);
	await expect(linkLocalPlayer("999", directory, store)).rejects.toThrow(
		"already linked",
	);
	await expect(
		linkLocalPlayer("bad subject", directory, store),
	).rejects.toThrow("visible ASCII");
	const taken = memoryStore([{ subject: "777", userId: "other-user" }]);
	await expect(linkLocalPlayer("777", directory, taken.store)).rejects.toThrow(
		"already linked",
	);
	expect(taken.rows).toHaveLength(1);
	expect(mappedUser(stored(rows), "1234567890", null)).toBe("local-player");
	expect(() => mappedUser([], "999", null)).toThrow();
});

const legacy = (identities: LinkedIdentity[]) => ({
	version: 1,
	sourceDigest: "0".repeat(64),
	coverageComplete: false,
	identities: identities.map((item) => ({
		issuer: "https://accounts.google.com",
		provider: "google",
		...item,
	})),
});
const wanted = [
	{ subject: "sub-a", userId: "user-a" },
	{ subject: "sub-b", userId: "user-b" },
];

test("registry import reads only a private, well-formed registry file", async () => {
	const { directory } = await stateDirectory();
	const path = `${directory}/registry.json`;
	await expect(readRegistry(path)).rejects.toThrow("not found");
	await createPrivate(path, legacy(wanted));
	expect(await readRegistry(path)).toEqual(wanted);
	await chmod(path, 0o644);
	await expect(readRegistry(path)).rejects.toThrow("mode 0600");
	await symlink(path, `${directory}/link.json`);
	await expect(readRegistry(`${directory}/link.json`)).rejects.toThrow(
		"regular file",
	);
	const duplicate = `${directory}/duplicate.json`;
	await createPrivate(
		duplicate,
		legacy([...wanted, { subject: "sub-a", userId: "user-c" }]),
	);
	await expect(readRegistry(duplicate)).rejects.toThrow("expected format");
	// A subject the app would refuse later is refused before the first write.
	for (const subject of ["bad subject", "", "é", "x".repeat(256)]) {
		const malformed = `${directory}/malformed-${subject.length}.json`;
		await createPrivate(malformed, legacy([{ subject, userId: "user-a" }]));
		await expect(readRegistry(malformed)).rejects.toThrow("expected format");
	}
	const broken = `${directory}/broken.json`;
	await Bun.write(broken, "{");
	await chmod(broken, 0o600);
	await expect(readRegistry(broken)).rejects.toThrow("valid JSON");
});

test("registry import is a dry run by default, idempotent and stops on any conflict", async () => {
	const fresh = memoryStore();
	expect(await importRegistry(fresh.store, wanted, false)).toEqual({
		total: 2,
		present: 0,
		missing: 2,
		conflicts: 0,
		unknownUsers: 0,
		created: 0,
	});
	expect(fresh.rows).toEqual([]);
	expect(await importRegistry(fresh.store, wanted, true)).toEqual({
		total: 2,
		present: 2,
		missing: 0,
		conflicts: 0,
		unknownUsers: 0,
		created: 2,
	});
	expect(fresh.rows).toEqual(wanted);
	expect(await importRegistry(fresh.store, wanted, true)).toMatchObject({
		present: 2,
		created: 0,
	});
	expect(fresh.rows).toHaveLength(2);
	for (const other of [
		{ subject: "sub-a", userId: "someone-else" },
		{ subject: "another-subject", userId: "user-b" },
	]) {
		const conflicted = memoryStore([other]);
		expect(await importRegistry(conflicted.store, wanted, true)).toMatchObject({
			conflicts: 1,
			created: 0,
		});
		expect(conflicted.rows).toEqual([other]);
	}
	const lost = memoryStore();
	lost.store.attach = async () => {};
	await expect(importRegistry(lost.store, wanted, true)).rejects.toThrow(
		"verification failed",
	);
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

test("existing credentials gain the broker and provisioner keys once and refuse key drift", async () => {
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
		provisioner: "synthetic-provisioner",
		messagingWriter: "synthetic-messaging",
	};
	const added = ["broker", "provisioner", "messagingWriter"];
	const keyFor = async (name: string, createMissing = true) => {
		if (createMissing && added.includes(name)) created.push(name);
		return keys[name] as string;
	};
	const upgraded = await upgradeCredentials(path, saved, keyFor);
	expect(upgraded.broker).toBe("synthetic-broker");
	expect(upgraded.provisioner).toBe("synthetic-provisioner");
	expect(upgraded.messagingWriter).toBe("synthetic-messaging");
	expect(created).toEqual(added);
	expect(await readPrivate<Credentials>(path)).toEqual({
		...saved,
		broker: "synthetic-broker",
		provisioner: "synthetic-provisioner",
		messagingWriter: "synthetic-messaging",
	});
	await upgradeCredentials(path, upgraded, keyFor);
	expect(created).toEqual(added);
	keys.broker = "replaced";
	await expect(upgradeCredentials(path, upgraded, keyFor)).rejects.toThrow(
		"broker key differs",
	);
});

test("registry import writes nothing while an entry points to a deleted account", async () => {
	const { rows, store } = memoryStore([], ["user-b"]);
	expect(await unknownAccounts(store, wanted)).toEqual(["user-b"]);
	for (const apply of [false, true])
		expect(await importRegistry(store, wanted, apply)).toEqual({
			total: 2,
			present: 0,
			missing: 2,
			conflicts: 0,
			unknownUsers: 1,
			created: 0,
		});
	expect(rows).toEqual([]);
	// An unreadable account is an error, never "missing" and never "present".
	const outage: IdentityStore = {
		...store,
		accountExists: async () => {
			throw new Error("Appwrite unavailable");
		},
	};
	await expect(importRegistry(outage, wanted, true)).rejects.toThrow(
		"Appwrite unavailable",
	);
	expect(rows).toEqual([]);
});

test("an account is unknown only when Appwrite says it does not exist", async () => {
	const lookup = (answer: () => Promise<unknown>) =>
		accountLookup({ get: answer } as never);
	expect(await lookup(async () => ({ $id: "user-a" }))("user-a")).toBe(true);
	expect(
		await lookup(async () => {
			throw new AppwriteException("missing", 404, "user_not_found");
		})("user-a"),
	).toBe(false);
	for (const error of [
		new AppwriteException("scope", 401, "general_unauthorized_scope"),
		new AppwriteException("route", 404, "general_route_not_found"),
		new Error("network"),
	])
		await expect(
			lookup(async () => {
				throw error;
			})("user-a"),
		).rejects.toBe(error);
});

test("orphan listing pages through every account and keeps only unreachable ones", async () => {
	const pages = [
		[
			{ $id: "with-password", passwordUpdate: "2026-01-01T00:00:00.000Z" },
			{ $id: "with-google", passwordUpdate: "" },
		],
		[{ $id: "orphan", passwordUpdate: "" }, { $id: "orphan-2" }],
	];
	const cursors: (string | undefined)[] = [];
	const read: string[] = [];
	const found = await orphanAccounts(
		async (after) => {
			cursors.push(after);
			return pages.shift() ?? [];
		},
		async (userId) => {
			read.push(userId);
			return userId === "with-google" ? { userId, subject: "sub-a" } : null;
		},
	);
	expect(found).toEqual({ scanned: 4, userIds: ["orphan", "orphan-2"] });
	expect(cursors).toEqual([undefined, "with-google", "orphan-2"]);
	// An account with a password is never looked up in the identity table.
	expect(read).toEqual(["with-google", "orphan", "orphan-2"]);
});
