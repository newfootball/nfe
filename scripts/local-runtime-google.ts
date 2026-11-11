import { lstat } from "node:fs/promises";
import { GOOGLE_ISSUER, registrySchema } from "../src/lib/oauth-registry";
import {
	appRoot,
	hash,
	loadOrCreate,
	oauthRedisUrl,
	readPrivate,
	redisPort,
	replacePrivate,
	state,
} from "./local-runtime-state";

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

type Registry = ReturnType<typeof registrySchema.parse>;
type Identity = Registry["identities"][number];
const registryOf = (identities: Identity[]): Registry => ({
	version: 1,
	sourceDigest: hash(JSON.stringify(identities)),
	coverageComplete: false,
	identities,
});

export const registryPath = (directory = state) =>
	`${directory}/oauth-registry.json`;

export async function ensureRegistry(directory = state) {
	const value = await loadOrCreate(registryPath(directory), () =>
		registryOf([]),
	);
	return registrySchema.parse(value);
}

/** Adds subject -> userId; idempotent, and refuses any ambiguous mapping. */
export function linkIdentity(
	registry: Registry,
	subject: string,
	userId: string,
) {
	if (!/^[\x21-\x7e]{1,255}$/.test(subject))
		throw new LocalSetupError(
			"Google subject must be 1-255 visible ASCII characters",
		);
	const bySubject = registry.identities.find(
		(item) => item.subject === subject,
	);
	const byUser = registry.identities.find((item) => item.userId === userId);
	if (bySubject && bySubject === byUser) return null;
	if (bySubject)
		throw new LocalSetupError("This Google subject is linked to another user");
	if (byUser)
		throw new LocalSetupError(
			`${userId} is already linked to another Google subject`,
		);
	return registrySchema.parse(
		registryOf([
			...registry.identities,
			{ issuer: GOOGLE_ISSUER, provider: "google", subject, userId },
		]),
	);
}

export async function linkLocalPlayer(subject: string, directory = state) {
	const fixture = await readPrivate<{ id: string }>(
		`${directory}/fixture.json`,
	).catch(() => {
		throw new LocalSetupError(
			"Local fixture missing; run `bun run local provision` first",
		);
	});
	const path = registryPath(directory);
	const before = await loadOrCreate<unknown>(path, () => registryOf([]));
	const after = linkIdentity(registrySchema.parse(before), subject, fixture.id);
	if (after) await replacePrivate(path, before, after);
	return { userId: fixture.id, changed: after !== null };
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
	const credentials = await readPrivate<{ session?: string; broker?: string }>(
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
	await ensureRegistry(directory);
	return {
		START_GOOGLE_ENABLED: "true",
		START_GOOGLE_CLIENT_ID: client.id,
		START_GOOGLE_CLIENT_SECRET: client.secret,
		START_OAUTH_BROKER_KEY: credentials.broker,
		START_OAUTH_REDIS_URL: oauthRedisUrl,
		START_OAUTH_REGISTRY_PATH: registryPath(directory),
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
