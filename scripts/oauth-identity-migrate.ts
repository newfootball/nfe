// Operator tool for the Google identity tables: applies the oauth-identity-v1
// schema and imports the legacy file registry once. It prints counts only:
// never a subject or a key. Account ids are printed only by the two explicit
// actions `unknown` and `orphans --ids`, which exist for manual cleanup.
import { lstat } from "node:fs/promises";
import { resolve } from "node:path";
import {
	AppwriteException,
	Client,
	Query,
	TablesDB,
	Users,
} from "node-appwrite";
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
	/** False only when Appwrite answers that the account does not exist. */
	accountExists(userId: string): Promise<boolean>;
};

/**
 * The provisioner key cannot read accounts (users.write only), so existence is
 * read with a users.read authority. Any other failure is not "missing".
 */
export function accountLookup(users: Users) {
	return async (userId: string) => {
		try {
			await users.get({ userId });
			return true;
		} catch (error) {
			if (
				error instanceof AppwriteException &&
				error.code === 404 &&
				error.type === "user_not_found"
			)
				return false;
			throw error;
		}
	};
}

export function appwriteStore(
	db: TablesDB,
	databaseId: string,
	event: "import" | "link",
	accountExists: IdentityStore["accountExists"],
): IdentityStore {
	return {
		accountExists,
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

/** Registry entries whose account no longer exists: ids only, never subjects. */
export async function unknownAccounts(
	store: IdentityStore,
	wanted: LinkedIdentity[],
) {
	const unknown: string[] = [];
	for (const item of wanted)
		if (!(await store.accountExists(item.userId))) unknown.push(item.userId);
	return unknown;
}

/**
 * Dry run unless `apply`. Any conflict, or any entry whose account no longer
 * exists, stops the import before the first write; a second run only reports
 * what is already present.
 */
export async function importRegistry(
	store: IdentityStore,
	wanted: LinkedIdentity[],
	apply: boolean,
) {
	const plan = importPlan(wanted, await related(store, wanted));
	const unknownUsers = (await unknownAccounts(store, wanted)).length;
	const report = {
		total: wanted.length,
		present: plan.present,
		missing: plan.create.length,
		conflicts: plan.conflicts,
		unknownUsers,
		created: 0,
	};
	if (plan.conflicts || unknownUsers || !apply) return report;
	for (const item of plan.create) {
		await store.attach(item);
		report.created++;
	}
	const after = importPlan(wanted, await related(store, wanted));
	if (after.present !== wanted.length)
		throw new MigrationError("Import verification failed");
	return { ...report, present: after.present, missing: 0 };
}

/**
 * Accounts nobody can sign in to: no password and no Google identity. It is
 * what an interrupted Google sign-up leaves behind. Listing only: the operator
 * checks each one before deleting it.
 */
export async function orphanAccounts(
	page: (
		after: string | undefined,
	) => Promise<{ $id: string; passwordUpdate?: string }[]>,
	byUser: (userId: string) => Promise<LinkedIdentity | null>,
) {
	const userIds: string[] = [];
	let scanned = 0;
	let after: string | undefined;
	for (;;) {
		const users = await page(after);
		const last = users.at(-1);
		if (!last) return { scanned, userIds };
		for (const user of users) {
			scanned++;
			if (!user.passwordUpdate && !(await byUser(user.$id)))
				userIds.push(user.$id);
		}
		after = last.$id;
	}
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
		db: new TablesDB(connection(keyName)),
	};
}
const connection = (keyName: string) =>
	new Client()
		.setEndpoint(need("START_APPWRITE_ENDPOINT"))
		.setProject(need("START_APPWRITE_PROJECT"))
		.setKey(need(keyName));
// Read-only use of the broker key (users.read). No key gains a scope for this.
const accounts = () => new Users(connection("START_OAUTH_BROKER_KEY"));

const usage =
	"Usage: bun run oauth:identity provision | import <registry.json> [--apply] | verify <registry.json> | unknown <registry.json> | orphans [--ids]";

async function listOrphans(ids: boolean) {
	const { db, databaseId } = database("START_OAUTH_PROVISIONER_KEY");
	const users = accounts();
	const found = await orphanAccounts(
		async (after) =>
			(
				await users.list({
					queries: [
						Query.limit(100),
						...(after ? [Query.cursorAfter(after)] : []),
					],
				})
			).users,
		(userId) => identityByUser(db, databaseId, userId),
	);
	return {
		mode: "orphans",
		scanned: found.scanned,
		orphans: found.userIds.length,
		...(ids ? { userIds: found.userIds } : {}),
	};
}
async function registryAction(
	action: "import" | "verify" | "unknown",
	path: string,
	apply: boolean,
) {
	const wanted = await readRegistry(path);
	const { db, databaseId } = database("START_OAUTH_PROVISIONER_KEY");
	const store = appwriteStore(
		db,
		databaseId,
		"import",
		accountLookup(accounts()),
	);
	if (action === "unknown")
		return { mode: "unknown", userIds: await unknownAccounts(store, wanted) };
	const report = await importRegistry(store, wanted, apply);
	const mode = action === "verify" ? "verify" : apply ? "apply" : "dry-run";
	if (
		report.conflicts ||
		report.unknownUsers ||
		(action === "verify" && report.missing)
	)
		process.exitCode = 1;
	return { mode, ...report };
}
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
		action === "orphans" &&
		(path === undefined || path === "--ids") &&
		flag === undefined
	)
		return listOrphans(path === "--ids");
	if (
		(action !== "import" && action !== "verify" && action !== "unknown") ||
		!path ||
		(flag !== undefined && (action !== "import" || flag !== "--apply"))
	)
		throw new MigrationError(usage);
	return registryAction(action, path, flag === "--apply");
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
