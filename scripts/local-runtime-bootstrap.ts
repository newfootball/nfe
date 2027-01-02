import assert from "node:assert/strict";
import { resolve } from "node:path";
import { Client, Permission, Role, TablesDB, Users } from "node-appwrite";
import {
	appRoot,
	createPrivate,
	databaseId,
	endpoint,
	extendPrivate,
	loadOrCreate,
	origin,
	projectId,
	readPrivate,
	replacePrivate,
	state,
} from "./local-runtime-state";
import { assertNotProduction } from "./seed-guard";

const scopes = {
	provision: [
		"users.read",
		"users.write",
		"databases.read",
		"databases.write",
		"tables.read",
		"tables.write",
		"columns.read",
		"columns.write",
		"indexes.read",
		"indexes.write",
		"rows.read",
		"rows.write",
	],
	health: ["health.read"],
	notification: ["rows.read", "rows.write"],
	lifecycle: ["rows.read", "rows.write"],
	account: ["rows.read", "rows.write", "users.read", "users.write"],
	session: ["sessions.write"],
	reader: ["rows.read"],
	writer: ["rows.write"],
	// Google sign-in broker: distinct from the session key, as the app requires.
	broker: ["users.read", "sessions.write"],
	// Google identity authority: creates accounts and owns the identity tables.
	provisioner: ["users.write", "rows.read", "rows.write"],
	// Messaging writer: the app requires it distinct from the profile, follow and
	// post-text writers, so it has its own key (created once, like the others).
	messagingWriter: ["rows.read", "rows.write"],
};
export type Credentials = {
	project: string;
	health: string;
	notification: string;
	lifecycle: string;
	account: string;
	provision: string;
	session: string;
	reader: string;
	writer: string;
	broker: string;
	provisioner: string;
	messagingWriter: string;
};
const configPath = `${state}/runtime.json`;
export const addedKeys = [
	"lifecycle",
	"account",
	"broker",
	"provisioner",
	"messagingWriter",
] as const;
/** Keys added after the first bootstrap are created once, never replaced. */
export async function upgradeCredentials(
	path: string,
	saved: Credentials,
	keyFor: (
		name: (typeof addedKeys)[number],
		createMissing?: boolean,
	) => Promise<string>,
) {
	let credentials = saved;
	for (const name of addedKeys) {
		if (!credentials[name]) {
			const secret = await keyFor(name);
			await extendPrivate(path, credentials, { [name]: secret });
			credentials = { ...credentials, [name]: secret };
		} else if (credentials[name] !== (await keyFor(name, false)))
			throw new Error(`Saved ${name} key differs; refusing replacement`);
	}
	return credentials;
}
export async function ensureConsoleSession(
	request: (path: string, body?: object) => Promise<unknown>,
	account: { id: string; email: string; password: string },
) {
	const login = { email: account.email, password: account.password };
	try {
		await request("/account/sessions/email", login);
		return;
	} catch (error) {
		if (![401, 404].includes((error as { code?: number }).code ?? 0))
			throw error;
	}
	await request("/account", {
		userId: account.id,
		...login,
		name: "Synthetic local console",
	});
	await request("/account/sessions/email", login);
}
export async function ensureConsoleResource(
	request: (path: string, body?: object) => Promise<unknown>,
	path: string,
	id: string,
	body: object,
) {
	try {
		return await request(`${path}/${id}`);
	} catch (error) {
		if ((error as { code?: number }).code !== 404) throw error;
	}
	return await request(path, body);
}
export async function bootstrap() {
	assertNotProduction(endpoint);
	const consoleAccount = await loadOrCreate(`${state}/console.json`, () => ({
		id: "local-console",
		email: "local-console@example.test",
		password: `Synthetic-${crypto.randomUUID()}-Aa1!`,
	}));
	let cookie = "";
	async function request(
		path: string,
		body?: object,
		method = body ? "POST" : "GET",
	) {
		const response = await fetch(`${endpoint}${path}`, {
			method,
			signal: AbortSignal.timeout(15_000),
			headers: {
				"Content-Type": "application/json",
				"X-Appwrite-Project": "console",
				Origin: "http://localhost",
				...(cookie ? { Cookie: cookie } : {}),
			},
			body: body ? JSON.stringify(body) : undefined,
		});
		if (!response.ok)
			throw Object.assign(new Error(`Local bootstrap HTTP${response.status}`), {
				code: response.status,
			});
		const cookies = response.headers.getSetCookie();
		if (cookies.length) cookie = cookies.map((c) => c.split(";")[0]).join("; ");
		if (response.status === 204) return { $id: "", secret: "" };
		return (await response.json()) as {
			$id: string;
			secret: string;
			keys?: { $id: string; secret: string; scopes: string[] }[];
		};
	}
	await ensureConsoleSession(request, consoleAccount);
	try {
		await ensureConsoleResource(request, "/teams", "local-team", {
			teamId: "local-team",
			name: "Synthetic local",
		});
		await ensureConsoleResource(request, "/projects", projectId, {
			projectId,
			name: "NFE synthetic local",
			teamId: "local-team",
		});
		const saved = `${state}/credentials.json`;
		const keys = (await request(`/projects/${projectId}/keys`)).keys ?? [];
		async function keyFor(name: keyof typeof scopes, createMissing = true) {
			const keyId = `local-${name}`;
			const found = keys.find((key) => key.$id === keyId);
			if (!found && !createMissing)
				throw new Error("Existing local key missing; refusing replacement");
			if (found)
				assert.deepEqual(
					[...found.scopes].sort(),
					[...scopes[name]].sort(),
					"Local key scope drift",
				);
			const key =
				found ??
				(await request(`/projects/${projectId}/keys`, {
					keyId,
					name: `Local ${name}`,
					scopes: scopes[name],
				}));
			assert.ok(
				key.secret,
				"Existing local key unavailable; do not reset credentials",
			);
			return key.secret;
		}
		let credentials: Credentials;
		if (await Bun.file(saved).exists()) {
			credentials = await upgradeCredentials(
				saved,
				await readPrivate<Credentials>(saved),
				keyFor,
			);
		} else {
			credentials = {
				project: projectId,
				health: "",
				notification: "",
				lifecycle: "",
				account: "",
				provision: "",
				session: "",
				reader: "",
				writer: "",
				broker: "",
				provisioner: "",
				messagingWriter: "",
			};
			for (const name of [
				"provision",
				"session",
				"reader",
				"writer",
				"health",
				"notification",
				"lifecycle",
				"account",
				"broker",
				"provisioner",
				"messagingWriter",
			] as const)
				credentials[name] = await keyFor(name);
			await createPrivate(saved, credentials);
		}
		assert.equal(credentials.project, projectId);
		return credentials;
	} finally {
		await request("/account/sessions/current", undefined, "DELETE");
	}
}
export async function provisionLocal(credentials: Credentials) {
	const client = new Client()
		.setEndpoint(endpoint)
		.setProject(projectId)
		.setKey(credentials.provision);
	const db = new TablesDB(client),
		users = new Users(client);
	const directory = resolve(appRoot, "tools/appwrite-schema");
	const { provision } = await import(`${directory}/provision.mts`);
	const { schemaDigest } = await import(`${directory}/schema.mts`);
	const { provisionProfileV2 } = await import(`${directory}/profile-v2.mts`);
	const { provisionMediaV3 } = await import(`${directory}/media-v3.mts`);
	const { provisionMessaging } = await import(`${directory}/messaging.mts`);
	let baseline: { digest: string } | undefined;
	try {
		baseline = (await db.getRow({
			databaseId,
			tableId: "schema_versions",
			rowId: "v1",
		})) as unknown as { digest: string };
	} catch (error) {
		if ((error as { code?: number }).code !== 404) throw error;
	}
	if (!baseline) await provision(db, databaseId);
	else assert.equal(baseline.digest, schemaDigest, "Schema baseline drift");
	await provisionProfileV2(db, databaseId);
	await provisionMediaV3(db, databaseId);
	await provisionMessaging(db, databaseId);
	const { provisionNotificationV1 } = await import(
		`${directory}/notification-v1.mts`
	);
	await provisionNotificationV1(db, databaseId);
	await (
		await import(`${directory}/notification-v2.mts`)
	).provisionNotificationV2(db, databaseId);
	await (
		await import(`${directory}/notification-v3.mts`)
	).provisionNotificationV3(db, databaseId);
	await (
		await import(`${directory}/notification-v4.mts`)
	).provisionNotificationV4(db, databaseId);
	const { provisionLifecycleV1 } = await import(
		`${directory}/lifecycle-v1.mts`
	);
	await provisionLifecycleV1(db, databaseId);
	const { provisionAccountLifecycleV1 } = await import(
		`${directory}/account-lifecycle-v1.mts`
	);
	await provisionAccountLifecycleV1(db, databaseId);
	const { provisionOauthIdentityV1 } = await import(
		`${directory}/oauth-identity-v1.mts`
	);
	await provisionOauthIdentityV1(db, databaseId);
	const { provisionAccountExportV1 } = await import(
		`${directory}/account-export-v1.mts`
	);
	await provisionAccountExportV1(db, databaseId);
	const { provisionHomeV1 } = await import(`${directory}/home-v1.mts`);
	await provisionHomeV1(db, databaseId);
	const { provisionGeoV1 } = await import(`${directory}/geo-v1.mts`);
	await provisionGeoV1(db, databaseId);
	const { provisionScoutV1 } = await import(`${directory}/scout-v1.mts`);
	await provisionScoutV1(db, databaseId);
	const { provisionScoutingV1 } = await import(`${directory}/scouting-v1.mts`);
	await provisionScoutingV1(db, databaseId);
	const { provisionScoutingV2 } = await import(`${directory}/scouting-v2.mts`);
	await provisionScoutingV2(db, databaseId);
	const { provisionScoutingV3 } = await import(`${directory}/scouting-v3.mts`);
	await provisionScoutingV3(db, databaseId);
	const { provisionScoutingV4 } = await import(`${directory}/scouting-v4.mts`);
	await provisionScoutingV4(db, databaseId);
	const fixture = await loadOrCreate(`${state}/fixture.json`, () => ({
		id: "local-player",
		email: "local-player@example.test",
		password: `Synthetic-${crypto.randomUUID()}-Aa1!`,
	}));
	try {
		await users.get({ userId: fixture.id });
	} catch (error) {
		if ((error as { code?: number }).code !== 404) throw error;
		await users.create({
			userId: fixture.id,
			email: fixture.email,
			password: fixture.password,
			name: "Synthetic local player",
		});
	}
	// Existing profiles are left untouched, including user edits and timestamps.
	for (const [tableId, data, permissions] of [
		[
			"profiles",
			{
				name: "Synthetic local player",
				nameFolded: "synthetic local player",
				image: null,
				biography: null,
				localisation: "Paris",
				position: [],
				foot: [],
				userType: "PLAYER",
				isOnboarded: true,
				createdAt: "2026-10-31T00:00:00.000Z",
				updatedAt: null,
			},
			[Permission.read(Role.any())],
		],
		[
			"private_profiles",
			{ role: "USER" },
			[
				Permission.read(Role.user(fixture.id)),
				Permission.read(Role.label("admin")),
			],
		],
	] as const) {
		try {
			await db.getRow({ databaseId, tableId, rowId: fixture.id });
		} catch (error) {
			if ((error as { code?: number }).code !== 404) throw error;
			await db.createRow({
				databaseId,
				tableId,
				rowId: fixture.id,
				data,
				permissions: [...permissions],
			});
		}
	}
	return fixture;
}
export async function configure(credentials: Credentials) {
	const config: Record<string, string> = {
		NODE_ENV: "production",
		PORT: "3564",
		START_LOCAL_RUNTIME: "1",
		START_APP_ORIGIN: origin,
		START_APPWRITE_ENDPOINT: endpoint,
		START_APPWRITE_PROJECT: projectId,
		START_APPWRITE_DATABASE: databaseId,
		START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
		START_LOCAL_HEALTH_KEY: credentials.health,
		START_APPWRITE_NOTIFICATION_WRITER_KEY: credentials.notification,
		START_APPWRITE_LIFECYCLE_WRITER_KEY: credentials.lifecycle,
		START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: credentials.account,
		START_ACCOUNT_DELETION_SYNTHETIC_PROJECT: projectId,
		START_APPWRITE_SESSION_KEY: credentials.session,
		START_APPWRITE_FEED_READER_KEY: credentials.reader,
		START_APPWRITE_MODERATION_READER_KEY: credentials.reader,
		START_APPWRITE_MEDIA_READER_KEY: credentials.reader,
	};
	for (const name of [
		"PROFILE",
		"FOLLOW",
		"INTERACTION",
		"MESSAGING",
		"MODERATION",
		"POST_TEXT",
		"MEDIA",
	])
		config[`START_APPWRITE_${name}_WRITER_KEY`] = credentials.writer;
	config.START_APPWRITE_MESSAGING_WRITER_KEY = credentials.messagingWriter;
	if (await Bun.file(configPath).exists()) {
		const previous = await readPrivate<Record<string, string>>(configPath);
		const messagingKey = "START_APPWRITE_MESSAGING_WRITER_KEY";
		if (
			previous[messagingKey] !== config[messagingKey] &&
			previous[messagingKey] === previous.START_APPWRITE_PROFILE_WRITER_KEY
		) {
			// One-time move of messaging off the writer key it shared with profile, follow and post-text.
			await replacePrivate(configPath, previous, {
				...previous,
				[messagingKey]: config[messagingKey] as string,
			});
			previous[messagingKey] = config[messagingKey] as string;
		}
		const allowedAdditions = [
			"START_APPWRITE_LIFECYCLE_WRITER_KEY",
			"START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY",
			"START_ACCOUNT_DELETION_SYNTHETIC_PROJECT",
		] as const;
		const addition: Record<string, string> = {};
		const expected = { ...config };
		for (const key of allowedAdditions) {
			if (!Object.hasOwn(previous, key)) {
				Reflect.deleteProperty(expected, key);
				addition[key] = config[key] as string;
			}
		}
		if (
			Object.keys(previous).length !== Object.keys(expected).length ||
			Object.entries(expected).some(([key, value]) => previous[key] !== value)
		)
			throw new Error(
				"Existing runtime configuration differs; refusing overwrite",
			);
		if (Object.keys(addition).length)
			await extendPrivate(configPath, previous, addition);
	} else await createPrivate(configPath, config);
	return config;
}
