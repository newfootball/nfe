// Operator tool for issue #148: seeds the fictional demo content set
// (scripts/demo-dataset.ts) into a target Appwrite project, or removes it.
// Dry run unless `--apply` is given. See docs/production.md "Demo content".
//
//   bun run demo:seed [seed] [--apply] [--target=<host>]
//   bun run demo:seed remove [--apply] [--target=<host>]
//
// A loopback endpoint needs nothing else. Any other endpoint needs
// `--target=<host>` equal to the START_APPWRITE_ENDPOINT host and
// NFE_DEMO_SEED_CONFIRM=1. Uses START_APPWRITE_ENDPOINT, START_APPWRITE_PROJECT,
// START_APPWRITE_DATABASE and NFE_DEMO_SEED_KEY (users.read, users.write,
// rows.read, rows.write). NFE_DEMO_PASSWORD, when set, becomes the password of
// every demo account so the presenter can sign in as them.
// No post is seeded: a post without media is an empty card. Demo videos are
// published through the app as each demo account (Backblaze is never called).
import { Client, Query, TablesDB, Users } from "node-appwrite";
import {
	buildDemo,
	DEMO_ACCOUNTS,
	DEMO_LABEL,
	type Demo,
	type DemoRow,
	type DemoUser,
	emailOf,
} from "./demo-dataset";
import { assertDemoTarget } from "./seed-guard";
import { purgeAccount } from "./seed-purge";

export const REQUIRED_SCHEMAS = [
	"home-v1",
	"geo-v1",
	"scout-v1",
	"scouting-v1",
	"scouting-v2",
	"scouting-v3",
	"messaging-v1",
] as const;

export type Store = {
	schemaApplied(version: string): Promise<boolean>;
	user(id: string): Promise<{ labels: string[]; email: string } | null>;
	createUser(user: DemoUser, password: string | undefined): Promise<void>;
	labelUser(id: string, labels: string[]): Promise<void>;
	setPassword(id: string, password: string): Promise<void>;
	row(tableId: string, rowId: string): Promise<Record<string, unknown> | null>;
	idsWhere(tableId: string, field: string, value: string): Promise<string[]>;
	createRow(row: DemoRow): Promise<"created" | "exists">;
	updateRow(row: DemoRow): Promise<void>;
	purge(id: string): Promise<string[]>;
};

type Count = Record<string, number>;
export type SeedPlan = {
	problems: string[];
	users: { create: string[]; update: string[] };
	rows: { create: Count; update: Count };
	writes: { row: DemoRow; exists: boolean }[];
};
const bump = (count: Count, key: string) => {
	count[key] = (count[key] ?? 0) + 1;
};

const UNIQUE: Record<string, string> = { profiles: "name" };
/** Rows of other owners already holding this row's unique value. */
async function uniqueClashes(store: Store, row: DemoRow) {
	const field = UNIQUE[row.tableId];
	if (!field) return [];
	const value = String(row.data[field]);
	const ids = await store.idsWhere(row.tableId, field, value);
	return ids
		.filter((id) => id !== row.rowId)
		.map((id) => `${row.tableId}.${field} "${value}" is taken by ${id}`);
}

// The label marks a demo account; the demo email also does, so a run that died
// between creating a user and labelling it can be resumed or removed.
const isDemoUser = (user: { labels: string[]; email: string }, email: string) =>
	user.labels.includes(DEMO_LABEL) || user.email === email;

/** Read-only: what a seed would change, and what blocks it. */
export async function planSeed(store: Store, demo: Demo): Promise<SeedPlan> {
	const plan: SeedPlan = {
		problems: [],
		users: { create: [], update: [] },
		rows: { create: {}, update: {} },
		writes: [],
	};
	for (const version of REQUIRED_SCHEMAS)
		if (!(await store.schemaApplied(version)))
			plan.problems.push(`schema ${version} is not applied`);
	for (const user of demo.users) {
		const existing = await store.user(user.id);
		if (!existing) plan.users.create.push(user.id);
		else if (!isDemoUser(existing, user.email))
			plan.problems.push(`${user.id} exists and is not a demo account`);
		else plan.users.update.push(user.id);
	}
	for (const row of demo.rows) {
		plan.problems.push(...(await uniqueClashes(store, row)));
		const exists = (await store.row(row.tableId, row.rowId)) !== null;
		bump(exists ? plan.rows.update : plan.rows.create, row.tableId);
		plan.writes.push({ row, exists });
	}
	return plan;
}

export async function applySeed(
	store: Store,
	demo: Demo,
	plan: SeedPlan,
	password: string | undefined,
) {
	if (plan.problems.length)
		throw new Error(`Seed blocked: ${plan.problems.join("; ")}`);
	for (const user of demo.users) {
		if (plan.users.create.includes(user.id))
			await store.createUser(user, password);
		else if (password) await store.setPassword(user.id, password);
		await store.labelUser(user.id, [DEMO_LABEL]);
	}
	const kept: string[] = [];
	for (const { row, exists } of plan.writes)
		if (exists) await store.updateRow(row);
		else if ((await store.createRow(row)) === "exists")
			kept.push(`${row.tableId}/${row.rowId}`);
	return { kept };
}

export type RemovePlan = { problems: string[]; accounts: string[] };
export async function planRemove(store: Store): Promise<RemovePlan> {
	const plan: RemovePlan = { problems: [], accounts: [] };
	for (const account of DEMO_ACCOUNTS) {
		const user = await store.user(account.id);
		const profile = await store.row("profiles", account.id);
		if (user && !isDemoUser(user, emailOf(account)))
			plan.problems.push(`${account.id} is not a demo account`);
		else if (!user && profile && profile.name !== account.name)
			plan.problems.push(`${account.id} profile is not the demo profile`);
		else if (user || profile) plan.accounts.push(account.id);
	}
	return plan;
}
export async function applyRemove(store: Store, plan: RemovePlan) {
	if (plan.problems.length)
		throw new Error(`Removal blocked: ${plan.problems.join("; ")}`);
	const media: string[] = [];
	for (const id of plan.accounts) media.push(...(await store.purge(id)));
	return { media };
}

export function parseArgs(args: string[]) {
	const known = new Set(["seed", "remove", "--apply"]);
	const target = args.find((a) => a.startsWith("--target="))?.slice(9);
	const unknown = args.filter(
		(a) => !known.has(a) && !a.startsWith("--target="),
	);
	if (unknown.length) throw new Error(`Unknown argument: ${unknown.join(" ")}`);
	return {
		command: args.includes("remove") ? ("remove" as const) : ("seed" as const),
		apply: args.includes("--apply"),
		target: target || undefined,
	};
}

type Env = Record<string, string | undefined>;
function required(env: Env, name: string) {
	const value = env[name];
	if (!value) throw new Error(`Missing ${name}`);
	return value;
}
const code = (e: unknown) => (e as { code?: number }).code;
async function orNull<T>(read: () => Promise<T>) {
	try {
		return await read();
	} catch (e) {
		if (code(e) === 404) return null;
		throw e;
	}
}

export function appwriteStore(env: Env): Store {
	const client = new Client()
		.setEndpoint(required(env, "START_APPWRITE_ENDPOINT"))
		.setProject(required(env, "START_APPWRITE_PROJECT"))
		.setKey(required(env, "NFE_DEMO_SEED_KEY"));
	const db = new TablesDB(client),
		users = new Users(client),
		databaseId = required(env, "START_APPWRITE_DATABASE");
	return {
		schemaApplied: async (version) =>
			(await orNull(() =>
				db.getRow({ databaseId, tableId: "schema_versions", rowId: version }),
			)) !== null,
		user: async (id) => {
			const user = await orNull(() => users.get({ userId: id }));
			return user ? { labels: user.labels ?? [], email: user.email } : null;
		},
		createUser: async (user, password) => {
			await users.create({
				userId: user.id,
				email: user.email,
				name: user.name,
				...(password ? { password } : {}),
			});
			await users.updateEmailVerification({
				userId: user.id,
				emailVerification: true,
			});
		},
		labelUser: async (id, labels) => {
			await users.updateLabels({ userId: id, labels });
		},
		setPassword: async (id, password) => {
			await users.updatePassword({ userId: id, password });
		},
		row: (tableId, rowId) =>
			orNull(() => db.getRow({ databaseId, tableId, rowId })),
		idsWhere: async (tableId, field, value) =>
			(
				await db.listRows({
					databaseId,
					tableId,
					queries: [
						Query.equal(field, value),
						Query.select(["$id"]),
						Query.limit(5),
					],
					total: false,
				})
			).rows.map((r) => r.$id),
		createRow: async (row) => {
			try {
				await db.createRow({ databaseId, ...row });
				return "created";
			} catch (e) {
				if (code(e) === 409) return "exists";
				throw e;
			}
		},
		updateRow: async (row) => {
			await db.updateRow({ databaseId, ...row });
		},
		purge: async (id) => {
			const media: string[] = [];
			await purgeAccount({ db, users, databaseId }, id, media);
			return media;
		},
	};
}

const out = (line: string) => process.stdout.write(`${line}\n`);

export async function main(
	args: string[],
	env: Env = process.env,
	connect: (env: Env) => Store = appwriteStore,
	now = new Date(),
) {
	const options = parseArgs(args);
	assertDemoTarget(
		required(env, "START_APPWRITE_ENDPOINT"),
		options.target,
		env,
	);
	const password = env.NFE_DEMO_PASSWORD;
	if (password !== undefined && password.length < 8)
		throw new Error("NFE_DEMO_PASSWORD must be at least 8 characters");
	const store = connect(env);
	if (options.command === "remove") {
		const plan = await planRemove(store);
		out(`demo accounts found: ${plan.accounts.join(", ") || "none"}`);
		for (const p of plan.problems) out(`BLOCKING: ${p}`);
		if (!options.apply) return out("Dry run. Re-run with --apply to remove.");
		const { media } = await applyRemove(store, plan);
		out(`removed ${plan.accounts.length} demo accounts`);
		if (media.length) out(`B2 media to purge by hand: ${media.join(" ")}`);
		return;
	}
	const demo = buildDemo(now);
	const plan = await planSeed(store, demo);
	out(
		`users: create ${plan.users.create.length}, update ${plan.users.update.length}`,
	);
	out(`rows to create: ${JSON.stringify(plan.rows.create)}`);
	out(`rows to update: ${JSON.stringify(plan.rows.update)}`);
	for (const p of plan.problems) out(`BLOCKING: ${p}`);
	if (!options.apply) return out("Dry run. Re-run with --apply to write.");
	const { kept } = await applySeed(store, demo, plan, password);
	for (const k of kept) out(`kept existing: ${k}`);
	out("Demo content seeded. Videos: publish them through the app.");
}

if (import.meta.main)
	await main(process.argv.slice(2)).catch((e: unknown) => {
		process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
		process.exit(1);
	});
