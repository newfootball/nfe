// Operator tool for the Google identity tables: applies the oauth-identity-v1
// schema and imports the legacy file registry once. It prints counts only:
// never a subject, a user id or a key.
import { lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { AppwriteException, Client, TablesDB } from "node-appwrite";
import {
	attachIdentity,
	identityByUser,
	identityRows,
} from "../src/lib/oauth-identity.server";
import {
	importPlan,
	type LinkedIdentity,
	provisionerIsolated,
	singleIdentity,
} from "../src/lib/oauth-identity-policy";
import { registrySchema } from "../src/lib/oauth-registry";

/** Error whose message holds no secret and may be shown to the operator. */
export class MigrationError extends Error {}

export type IdentityStore = {
	bySubject(subject: string): Promise<LinkedIdentity | null>;
	byUser(userId: string): Promise<LinkedIdentity | null>;
	attach(item: LinkedIdentity): Promise<unknown>;
};

export function appwriteStore(
	db: TablesDB,
	databaseId: string,
	event: "import" | "link",
): IdentityStore {
	return {
		bySubject: async (subject) =>
			singleIdentity(await identityRows(db, databaseId, subject), { subject }),
		byUser: (userId) => identityByUser(db, databaseId, userId),
		attach: (item) =>
			attachIdentity(db, databaseId, { ...item, event, actor: "operator" }),
	};
}

/** The registry keeps the same private-file rule the app enforced on it. */
export async function readRegistry(path: string): Promise<LinkedIdentity[]> {
	const info = await lstat(path).catch(() => {
		throw new MigrationError("Registry file not found");
	});
	if (
		!info.isFile() ||
		info.isSymbolicLink() ||
		(info.mode & 0o777) !== 0o600 ||
		info.uid !== process.getuid?.()
	)
		throw new MigrationError(
			"Registry must be a regular file with mode 0600 owned by the current user",
		);
	let value: unknown;
	try {
		value = JSON.parse(await Bun.file(path).text());
	} catch {
		throw new MigrationError("Registry is not valid JSON");
	}
	const parsed = registrySchema.safeParse(value);
	if (!parsed.success)
		throw new MigrationError("Registry does not match the expected format");
	return parsed.data.identities.map(({ subject, userId }) => ({
		subject,
		userId,
	}));
}

async function related(store: IdentityStore, wanted: LinkedIdentity[]) {
	const found = new Map<string, LinkedIdentity>();
	for (const item of wanted)
		for (const row of [
			await store.bySubject(item.subject),
			await store.byUser(item.userId),
		])
			if (row) found.set(`${row.userId}\n${row.subject}`, row);
	return [...found.values()];
}

/**
 * Dry run unless `apply`. Any conflict stops the import before the first
 * write; a second run only reports what is already present.
 */
export async function importRegistry(
	store: IdentityStore,
	wanted: LinkedIdentity[],
	apply: boolean,
) {
	const plan = importPlan(wanted, await related(store, wanted));
	const report = {
		total: wanted.length,
		present: plan.present,
		missing: plan.create.length,
		conflicts: plan.conflicts,
		created: 0,
	};
	if (plan.conflicts || !apply) return report;
	for (const item of plan.create) {
		await store.attach(item);
		report.created++;
	}
	const after = importPlan(wanted, await related(store, wanted));
	if (after.present !== wanted.length)
		throw new MigrationError("Import verification failed");
	return { ...report, present: after.present, missing: 0 };
}

function need(name: string) {
	const value = process.env[name];
	if (!value) throw new MigrationError(`${name} is required`);
	return value;
}
function database(keyName: string) {
	if (
		keyName === "START_OAUTH_PROVISIONER_KEY" &&
		!provisionerIsolated(process.env)
	)
		throw new MigrationError(
			"START_OAUTH_PROVISIONER_KEY must be set and differ from every other key",
		);
	return {
		databaseId: need("START_APPWRITE_DATABASE"),
		db: new TablesDB(
			new Client()
				.setEndpoint(need("START_APPWRITE_ENDPOINT"))
				.setProject(need("START_APPWRITE_PROJECT"))
				.setKey(need(keyName)),
		),
	};
}

const usage =
	"Usage: bun run oauth:identity provision | import <registry.json> [--apply] | verify <registry.json>";

async function main([action, path, flag]: string[]) {
	if (action === "provision" && !path) {
		const { db, databaseId } = database("NFE_OAUTH_SCHEMA_KEY");
		const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
		const { provisionOauthIdentityV1 } = await import(
			`${directory}/oauth-identity-v1.mts`
		);
		return provisionOauthIdentityV1(db, databaseId);
	}
	if (
		(action !== "import" && action !== "verify") ||
		!path ||
		(flag !== undefined && (action !== "import" || flag !== "--apply"))
	)
		throw new MigrationError(usage);
	const wanted = await readRegistry(path);
	const { db, databaseId } = database("START_OAUTH_PROVISIONER_KEY");
	const report = await importRegistry(
		appwriteStore(db, databaseId, "import"),
		wanted,
		flag === "--apply",
	);
	const mode =
		action === "verify" ? "verify" : flag === "--apply" ? "apply" : "dry-run";
	if (report.conflicts || (action === "verify" && report.missing))
		process.exitCode = 1;
	return { mode, ...report };
}

if (import.meta.main) {
	try {
		process.stdout.write(`${JSON.stringify(await main(Bun.argv.slice(2)))}\n`);
	} catch (error) {
		const message =
			error instanceof MigrationError
				? error.message
				: error instanceof AppwriteException
					? `Appwrite refused the request (${error.code} ${error.type})`
					: "Identity migration failed (no secrets printed)";
		process.stderr.write(`${message}\n`);
		process.exitCode = 1;
	}
}
