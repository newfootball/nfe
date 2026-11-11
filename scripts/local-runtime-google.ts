import { lstat } from "node:fs/promises";
import { Client, TablesDB, Users } from "node-appwrite";
import { subjectPattern } from "../src/lib/oauth-registry";
import {
	appRoot,
	databaseId,
	endpoint,
	oauthRedisUrl,
	projectId,
	readPrivate,
	redisPort,
	state,
} from "./local-runtime-state";
import {
	accountLookup,
	appwriteStore,
	type IdentityStore,
	importRegistry,
} from "./oauth-identity-migrate";

/** Error whose message holds no secret and may be shown to the developer. */
export class LocalSetupError extends Error {}

const googleKeys = ["START_GOOGLE_CLIENT_ID", "START_GOOGLE_CLIENT_SECRET"];

/**
 * Reads only the two Google client keys from a dotenv file. Every other line is
 * ignored, so the file can keep unrelated developer settings.
 */
function dotenvEntry(raw: string) {
	const line = raw.trim().replace(/^export\s+/, "");
	const separator = line.indexOf("=");
	if (line.startsWith("#") || separator < 1) return null;
	const key = line.slice(0, separator).trim();
	const value = line.slice(separator + 1).trim();
	const quote = value[0];
	const quoted = (quote === '"' || quote === "'") && value.endsWith(quote);
	return {
		key,
		value: quoted ? value.slice(1, -1) : value.replace(/\s+#.*$/, ""),
	};
}
export function parseGoogleClient(text: string) {
	const found: Record<string, string> = {};
	for (const raw of text.split(/\r?\n/)) {
		const entry = dotenvEntry(raw);
		if (!entry || !googleKeys.includes(entry.key)) continue;
		if (Object.hasOwn(found, entry.key))
			throw new LocalSetupError(
				`.env.local defines ${entry.key} more than once`,
			);
		found[entry.key] = entry.value;
	}
	const id = found.START_GOOGLE_CLIENT_ID ?? "";
	const secret = found.START_GOOGLE_CLIENT_SECRET ?? "";
	if (!id && !secret) return null;
	if (!id || !secret)
		throw new LocalSetupError(
			".env.local must define both START_GOOGLE_CLIENT_ID and START_GOOGLE_CLIENT_SECRET",
		);
	if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) || /\s/.test(secret))
		throw new LocalSetupError(
			".env.local Google client values are malformed (values not printed)",
		);
	return { id, secret };
}

type LocalCredentials = {
	session?: string;
	broker?: string;
	provisioner?: string;
};
function provisionerKey(credentials: LocalCredentials) {
	const key = credentials.provisioner;
	if (!key || key === credentials.session || key === credentials.broker)
		throw new LocalSetupError(
			"Local provisioner key missing; run `bun run local provision` once to add it",
		);
	return key;
}
async function localStore(directory: string): Promise<IdentityStore> {
	const credentials = await readPrivate<LocalCredentials>(
		`${directory}/credentials.json`,
	);
	const client = (key: string) =>
		new Client().setEndpoint(endpoint).setProject(projectId).setKey(key);
	const provisioner = provisionerKey(credentials);
	if (!credentials.broker)
		throw new LocalSetupError(
			"Local broker key missing; run `bun run local provision` once to add it",
		);
	return appwriteStore(
		new TablesDB(client(provisioner)),
		databaseId,
		"link",
		accountLookup(new Users(client(credentials.broker))),
	);
}

/**
 * Links subject -> fixture user in the local identity table; idempotent, and
 * refuses a subject or a user already linked elsewhere.
 */
export async function linkLocalPlayer(
	subject: string,
	directory = state,
	store?: IdentityStore,
) {
	if (!subjectPattern.test(subject))
		throw new LocalSetupError(
			"Google subject must be 1-255 visible ASCII characters",
		);
	const fixture = await readPrivate<{ id: string }>(
		`${directory}/fixture.json`,
	).catch(() => {
		throw new LocalSetupError(
			"Local fixture missing; run `bun run local provision` first",
		);
	});
	const report = await importRegistry(
		store ?? (await localStore(directory)),
		[{ subject, userId: fixture.id }],
		true,
	);
	if (report.unknownUsers)
		throw new LocalSetupError(
			"Local fixture account missing; run `bun run local provision` first",
		);
	if (report.conflicts)
		throw new LocalSetupError(
			"This Google subject or the local player is already linked elsewhere",
		);
	return { userId: fixture.id, changed: report.created === 1 };
}

/**
 * Google stays off unless the developer's gitignored `.env.local` holds a Google
 * client. The secrets only reach the app process environment; they are never
 * written to `.local-runtime/runtime.json`.
 */
export async function localGoogleEnv(
	options: { envFile?: string; directory?: string } = {},
): Promise<Record<string, string>> {
	const envFile = options.envFile ?? `${appRoot}/.env.local`;
	const directory = options.directory ?? state;
	let info: Awaited<ReturnType<typeof lstat>>;
	try {
		info = await lstat(envFile);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw error;
	}
	if (
		!info.isFile() ||
		info.isSymbolicLink() ||
		info.uid !== process.getuid?.()
	)
		throw new LocalSetupError(
			".env.local must be a regular file owned by the current user",
		);
	const client = parseGoogleClient(await Bun.file(envFile).text());
	if (!client) return {};
	const credentials = await readPrivate<LocalCredentials>(
		`${directory}/credentials.json`,
	);
	if (!credentials.broker || credentials.broker === credentials.session)
		throw new LocalSetupError(
			"Local broker key missing; run `bun run local provision` once to add it",
		);
	const compose = await readPrivate<{
		services: Record<string, { ports?: string[] }>;
	}>(`${directory}/compose.json`);
	if (
		JSON.stringify(compose.services.redis?.ports) !== JSON.stringify(redisPort)
	)
		throw new LocalSetupError(
			"Local Redis not published; run `bun run local prepare` then `bun run local up`",
		);
	return {
		START_GOOGLE_ENABLED: "true",
		START_GOOGLE_CLIENT_ID: client.id,
		START_GOOGLE_CLIENT_SECRET: client.secret,
		START_OAUTH_BROKER_KEY: credentials.broker,
		START_OAUTH_PROVISIONER_KEY: provisionerKey(credentials),
		START_OAUTH_REDIS_URL: oauthRedisUrl,
	};
}

if (import.meta.main) {
	try {
		const [action, subject] = Bun.argv.slice(2);
		if (action !== "link" || !subject)
			throw new LocalSetupError(
				"Usage: bun run local:google-link <google-subject>",
			);
		const result = await linkLocalPlayer(subject);
		process.stdout.write(
			`${result.changed ? "Linked" : "Already linked"}: Google subject -> ${result.userId}\n`,
		);
	} catch (error) {
		process.stderr.write(
			`${error instanceof LocalSetupError ? error.message : "Google link failed (no secrets printed)"}\n`,
		);
		process.exitCode = 1;
	}
}
