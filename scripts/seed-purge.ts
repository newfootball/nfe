// Operator tool for issue #111: finds the accounts the legacy Prisma seed
// (nfe-webapp prisma/seeds) created with Faker, and their content, in the
// business database. Dry run unless `--apply` is given.
//
//   bun run seed:purge [--expect 20] [--gap 120] [--plan plan.json]
//       Dry run. Prints the seed accounts, counts per table and sample ids.
//       With --plan, writes the reviewed account ids when every check passes.
//   bun run seed:purge --apply --plan plan.json
//       Deletes exactly the reviewed accounts after re-checking them. Safe to
//       re-run after an interruption.
//
// A seed account must carry two independent marks:
//   1. time travel: it owns a post created before the account itself
//      (Faker `date.past()` dates posts before the seed run; a real member
//      cannot post before signing up);
//   2. burst: its account was created in the same burst as the other seed
//      accounts (the seed loop created them seconds apart).
// Any account carrying only one mark, a count other than --expect, or a
// protected account among the marked ones blocks --apply. Protected accounts
// are never deleted: Auth users labelled admin, Auth users with a password
// (Faker accounts never had one) and the profile named `Hatem Ben Arfa`.
//
// Uses START_APPWRITE_ENDPOINT, START_APPWRITE_PROJECT, START_APPWRITE_DATABASE
// and NFE_SEED_PURGE_KEY (users.read, users.write, rows.read, rows.write).
// B2 media objects are not deleted: their ids are reported for a manual purge.
import { readFile, writeFile } from "node:fs/promises";
import { Client, Query, TablesDB, Users } from "node-appwrite";

export const OWNER_PROFILE_NAME = "Hatem Ben Arfa";
const PAGE = 100;
const SAMPLE = 5;

export type SeedProfile = {
	$id: string;
	name: string | null;
	createdAt: string;
};
export type SeedPost = { $id: string; userId: string; createdAt: string };
export type SeedAccount = { $id: string; labels: string[]; password: boolean };
export type PlanInput = {
	profiles: SeedProfile[];
	posts: SeedPost[];
	accounts: SeedAccount[];
	expect: number;
	gapMs: number;
};
export type Plan = {
	candidates: string[];
	protectedIds: string[];
	kept: { id: string; posts: number }[];
	timeTravelOnly: string[];
	burstOnly: string[];
	burst: { from: string; to: string; size: number } | null;
	postsPerCandidate: Record<string, number>;
	problems: string[];
	warnings: string[];
};

const time = (value: string) => Date.parse(value);

function marks(input: PlanInput) {
	const profiles = new Map(input.profiles.map((p) => [p.$id, p]));
	const postsByUser = new Map<string, number>();
	const timeTravel = new Set<string>();
	for (const post of input.posts) {
		postsByUser.set(post.userId, (postsByUser.get(post.userId) ?? 0) + 1);
		const owner = profiles.get(post.userId);
		if (owner && time(post.createdAt) < time(owner.createdAt))
			timeTravel.add(owner.$id);
	}
	return { postsByUser, timeTravel };
}

/** The account creation burst holding the most time-travel accounts. */
function seedBurst(input: PlanInput, timeTravel: Set<string>) {
	const sorted = input.profiles
		.filter((p) => Number.isFinite(time(p.createdAt)))
		.sort((a, b) => time(a.createdAt) - time(b.createdAt));
	const clusters: SeedProfile[][] = [];
	let previous: SeedProfile | undefined;
	for (const p of sorted) {
		const close =
			previous && time(p.createdAt) - time(previous.createdAt) <= input.gapMs;
		if (close) clusters.at(-1)?.push(p);
		else clusters.push([p]);
		previous = p;
	}
	const marked = (c: SeedProfile[]) =>
		c.filter((p) => timeTravel.has(p.$id)).length;
	let best: SeedProfile[] = [];
	for (const c of clusters) if (marked(c) > marked(best)) best = c;
	const [first] = best;
	const last = best.at(-1);
	return {
		ids: new Set(best.map((p) => p.$id)),
		span:
			first && last
				? { from: first.createdAt, to: last.createdAt, size: best.length }
				: null,
	};
}

function checks(input: PlanInput, found: number, single: [string, number][]) {
	const problems = single
		.filter(([, n]) => n)
		.map(([mark, n]) => `${n} accounts carry only the ${mark} mark`);
	if (found !== input.expect)
		problems.push(`found ${found} seed accounts, expected ${input.expect}`);
	return problems;
}

/** Pure: rows in, plan out. Never lists a protected account as a candidate. */
export function planPurge(input: PlanInput): Plan {
	const owners = input.profiles
		.filter((p) => p.name === OWNER_PROFILE_NAME)
		.map((p) => p.$id);
	const protectedIds = new Set([
		...owners,
		...input.accounts
			.filter((a) => a.labels.includes("admin") || a.password)
			.map((a) => a.$id),
	]);
	const { postsByUser, timeTravel } = marks(input);
	const burst = seedBurst(input, timeTravel);
	const both = (id: string) => timeTravel.has(id) && burst.ids.has(id);
	const either = (id: string) => timeTravel.has(id) || burst.ids.has(id);
	const open = (id: string) => !protectedIds.has(id);
	const candidates = [...timeTravel].filter((id) => both(id) && open(id));
	const timeTravelOnly = [...timeTravel].filter((id) => !both(id) && open(id));
	const burstOnly = [...burst.ids].filter((id) => !both(id) && open(id));
	const posts = (id: string) => postsByUser.get(id) ?? 0;
	const problems = [
		...(owners.length === 1
			? []
			: [
					`profile "${OWNER_PROFILE_NAME}" resolves to ${owners.length} rows, expected 1`,
				]),
		...owners
			.filter(either)
			.map(() => `profile "${OWNER_PROFILE_NAME}" carries a seed mark`),
		...checks(input, candidates.length, [
			["time-travel", timeTravelOnly.length],
			["burst", burstOnly.length],
		]),
	];
	return {
		candidates: candidates.sort(),
		protectedIds: [...protectedIds].sort(),
		kept: [...protectedIds]
			.filter(either)
			.map((id) => ({ id, posts: posts(id) })),
		timeTravelOnly,
		burstOnly,
		burst: burst.span,
		postsPerCandidate: Object.fromEntries(
			candidates.map((id) => [id, posts(id)]),
		),
		problems,
		warnings: candidates
			.filter((id) => posts(id) < 3 || posts(id) > 10)
			.map((id) => `${id} owns ${posts(id)} posts, the seed made 3 to 10`),
	};
}

/**
 * Pure: may the reviewed plan be applied to the current rows? An account the
 * plan lists stops carrying the marks once its posts are deleted, so a resumed
 * run accepts it only when it owns no post any more.
 */
export function approve(
	reviewed: string[],
	fresh: Plan,
	postsByUser: Map<string, number>,
) {
	const plan = new Set(reviewed);
	const problems = fresh.problems.filter(
		(p) => !/^found \d+ seed accounts|carry only the/.test(p),
	);
	const purged = (id: string) => plan.has(id) && !postsByUser.get(id);
	for (const id of [...fresh.timeTravelOnly, ...fresh.burstOnly])
		if (!purged(id)) problems.push(`${id} carries only one seed mark`);
	for (const id of fresh.candidates)
		if (!plan.has(id))
			problems.push(`${id} is a seed account missing from the plan`);
	for (const id of reviewed) {
		if (fresh.protectedIds.includes(id)) problems.push(`${id} is protected`);
		else if (!fresh.candidates.includes(id) && !purged(id))
			problems.push(`${id} no longer carries the seed marks`);
	}
	return problems;
}

// Every row a seed account owns or caused. Mirrors the account deletion
// cascade (src/lib/account-deletion-steps.server.ts) plus the rows it keys by id.
export const ownedRows = [
	["messages", "fromUserId"],
	["messages", "toUserId"],
	["message_conversations", "participantA"],
	["message_conversations", "participantB"],
	["message_limits", "senderId"],
	["follows", "followerId"],
	["follows", "followingId"],
	["likes", "userId"],
	["favorites", "userId"],
	["comments", "userId"],
	["signals", "userId"],
	["notifications", "userId"],
	["notifications_v1", "actorId"],
	["notifications_v1", "recipientId"],
	["notification_outbox_v1", "actorId"],
	["notification_outbox_v1", "recipientId"],
	["oauth_identities", "userId"],
	["oauth_identity_events", "userId"],
	["notification_preferences_v1", "userId"],
	["account_data_exports", "ownerId"],
	["notification_push_preferences_v1", "userId"],
	["push_subscriptions_v1", "userId"],
	["scout_shortlists", "scoutId"],
	["scout_shortlists", "playerId"],
	["scout_searches", "scoutId"],
	["blocks", "blockerId"],
	["blocks", "blockedId"],
	["content_reports", "targetUserId"],
	["content_reports", "userId"],
	["post_views", "viewerId"],
	["post_views", "authorId"],
	["post_lifecycle_locks", "ownerId"],
	["post_lifecycle_operations", "ownerId"],
	["verification_events", "userId"],
	["account_suspension_events", "userId"],
	["account_lifecycle_operations", "ownerId"],
	["media_assets", "ownerId"],
] as const;
export const postRows = [
	["likes", "postId"],
	["favorites", "postId"],
	["comments", "postId"],
	["signals", "postId"],
	["media", "postId"],
	["post_views", "postId"],
	["featured_posts", "postId"],
] as const;
export const keyedByAccount = [
	"profile_locations",
	"private_profiles",
	"account_suspensions",
	"account_lifecycle_anchors",
	"profiles",
] as const;
export const keyedByPost = ["post_private", "post_lifecycle_locks"] as const;

type Row = Record<string, unknown> & { $id: string };
type Db = { db: TablesDB; users: Users; databaseId: string };

function env(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(`Missing ${name}`);
	return value;
}
function connect(): Db {
	const client = new Client()
		.setEndpoint(env("START_APPWRITE_ENDPOINT"))
		.setProject(env("START_APPWRITE_PROJECT"))
		.setKey(env("NFE_SEED_PURGE_KEY"));
	return {
		db: new TablesDB(client),
		users: new Users(client),
		databaseId: env("START_APPWRITE_DATABASE"),
	};
}
const code = (e: unknown) => (e as { code?: number }).code;
const absent = (e: unknown) =>
	code(e) === 404 &&
	["table_not_found", "collection_not_found"].includes(
		String((e as { type?: string }).type),
	);

async function readAll(c: Db, tableId: string, select: string[]) {
	const rows: Row[] = [];
	for (;;) {
		const last = rows.at(-1);
		const page = await c.db.listRows({
			databaseId: c.databaseId,
			tableId,
			queries: [
				Query.orderAsc("$id"),
				Query.limit(PAGE),
				Query.select(select),
				...(last ? [Query.cursorAfter(last.$id)] : []),
			],
			total: false,
		});
		rows.push(...(page.rows as Row[]));
		if (page.rows.length < PAGE) return rows;
	}
}
async function readAccounts(c: Db): Promise<SeedAccount[]> {
	const accounts: SeedAccount[] = [];
	for (;;) {
		const last = accounts.at(-1);
		const page = await c.users.list({
			queries: [
				Query.orderAsc("$id"),
				Query.limit(PAGE),
				...(last ? [Query.cursorAfter(last.$id)] : []),
			],
			total: false,
		});
		accounts.push(
			...page.users.map((u) => ({
				$id: u.$id,
				labels: u.labels ?? [],
				password: Boolean(u.passwordUpdate),
			})),
		);
		if (page.users.length < PAGE) return accounts;
	}
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;
async function snapshot(c: Db, expect: number, gapMs: number) {
	const [profiles, posts, accounts] = await Promise.all([
		readAll(c, "profiles", ["$id", "name", "createdAt"]),
		readAll(c, "posts", ["$id", "userId", "createdAt"]),
		readAccounts(c),
	]);
	const input: PlanInput = {
		profiles: profiles.map((p) => ({
			$id: p.$id,
			name: typeof p.name === "string" ? p.name : null,
			createdAt: String(p.createdAt),
		})),
		posts: posts.map((p) => ({
			$id: p.$id,
			userId: String(p.userId),
			createdAt: String(p.createdAt),
		})),
		accounts,
		expect,
		gapMs,
	};
	const postsByUser = new Map<string, number>();
	for (const p of input.posts)
		postsByUser.set(p.userId, (postsByUser.get(p.userId) ?? 0) + 1);
	return { input, plan: planPurge(input), postsByUser };
}

function chunks<T>(values: T[]) {
	const out: T[][] = [];
	for (let i = 0; i < values.length; i += PAGE)
		out.push(values.slice(i, i + PAGE));
	return out;
}
async function count(c: Db, tableId: string, field: string, ids: string[]) {
	let total = 0;
	const samples: string[] = [];
	try {
		for (const part of chunks(ids)) {
			const page = await c.db.listRows({
				databaseId: c.databaseId,
				tableId,
				queries: [
					Query.equal(field, part),
					Query.select(["$id"]),
					Query.limit(SAMPLE),
				],
				total: true,
			});
			total += page.total;
			samples.push(...page.rows.map((r) => r.$id));
		}
	} catch (e) {
		if (absent(e)) return null;
		throw e;
	}
	return { total, samples: samples.slice(0, SAMPLE) };
}
const keyed = (c: Db, tableId: string, ids: string[]) =>
	count(c, tableId, "$id", ids);
async function inventory(c: Db, ids: string[]) {
	const posts = (
		await Promise.all(
			chunks(ids).map((part) =>
				c.db.listRows({
					databaseId: c.databaseId,
					tableId: "posts",
					queries: [
						Query.equal("userId", part),
						Query.select(["$id"]),
						Query.limit(5000),
					],
					total: false,
				}),
			),
		)
	).flatMap((p) => p.rows.map((r) => r.$id));
	const lines: [string, { total: number; samples: string[] } | null][] = [];
	lines.push([
		"posts.userId",
		{ total: posts.length, samples: posts.slice(0, SAMPLE) },
	]);
	for (const [table, field] of postRows)
		lines.push([
			`${table}.${field} (seed posts)`,
			await count(c, table, field, posts),
		]);
	for (const table of keyedByPost)
		lines.push([`${table}.$id (seed posts)`, await keyed(c, table, posts)]);
	for (const [table, field] of ownedRows)
		lines.push([`${table}.${field}`, await count(c, table, field, ids)]);
	for (const table of keyedByAccount)
		lines.push([`${table}.$id`, await keyed(c, table, ids)]);
	return lines;
}

async function purgeWhere(
	c: Db,
	tableId: string,
	field: string,
	value: string,
) {
	let removed = 0;
	for (;;) {
		let rows: Row[];
		try {
			rows = (
				await c.db.listRows({
					databaseId: c.databaseId,
					tableId,
					queries: [
						Query.equal(field, value),
						Query.select(["$id"]),
						Query.limit(PAGE),
					],
					total: false,
				})
			).rows as Row[];
		} catch (e) {
			if (absent(e)) return removed;
			throw e;
		}
		if (!rows.length) return removed;
		for (const row of rows) {
			if (tableId === "notification_outbox_v1")
				await purgeWhere(c, "notification_recovery_v1", "outboxId", row.$id);
			await removeRow(c, tableId, row.$id);
			removed++;
		}
	}
}
async function removeRow(c: Db, tableId: string, rowId: string) {
	try {
		await c.db.deleteRow({ databaseId: c.databaseId, tableId, rowId });
		return true;
	} catch (e) {
		if (code(e) === 404) return false;
		throw e;
	}
}
async function idsWhere(c: Db, tableId: string, field: string, value: string) {
	const ids: string[] = [];
	try {
		for (;;) {
			const last = ids.at(-1);
			const page = await c.db.listRows({
				databaseId: c.databaseId,
				tableId,
				queries: [
					Query.equal(field, value),
					Query.orderAsc("$id"),
					Query.select(["$id"]),
					Query.limit(PAGE),
					...(last ? [Query.cursorAfter(last)] : []),
				],
				total: false,
			});
			ids.push(...page.rows.map((r) => r.$id));
			if (page.rows.length < PAGE) return ids;
		}
	} catch (e) {
		if (absent(e)) return ids;
		throw e;
	}
}
async function purgePost(c: Db, postId: string, media: string[]) {
	media.push(...(await idsWhere(c, "media", "postId", postId)));
	for (const [table, field] of postRows)
		await purgeWhere(c, table, field, postId);
	for (const table of keyedByPost) await removeRow(c, table, postId);
	await removeRow(c, "posts", postId);
}
async function purgeAccount(c: Db, id: string, media: string[]) {
	if ((await idsWhere(c, "account_data_exports", "ownerId", id)).length)
		throw new Error(
			`${id} has data exports with stored files; purge it by account deletion`,
		);
	for (const postId of await idsWhere(c, "posts", "userId", id))
		await purgePost(c, postId, media);
	media.push(...(await idsWhere(c, "media_assets", "ownerId", id)));
	for (const [table, field] of ownedRows) await purgeWhere(c, table, field, id);
	for (const table of keyedByAccount) await removeRow(c, table, id);
	try {
		await c.users.delete({ userId: id });
	} catch (e) {
		if (code(e) !== 404) throw e;
	}
}

function option(args: string[], name: string) {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
}
function report(plan: Plan) {
	out(
		`burst: ${plan.burst ? `${plan.burst.size} accounts ${plan.burst.from} .. ${plan.burst.to}` : "none"}`,
	);
	out(`seed accounts: ${plan.candidates.length}`);
	for (const id of plan.candidates)
		out(`  ${id}  posts=${plan.postsPerCandidate[id]}`);
	out(
		`kept (protected, marked): ${plan.kept.map((k) => `${k.id} posts=${k.posts}`).join(", ") || "none"}`,
	);
	out(`time-travel only: ${plan.timeTravelOnly.join(", ") || "none"}`);
	out(`burst only: ${plan.burstOnly.join(", ") || "none"}`);
	for (const w of plan.warnings) out(`warning: ${w}`);
	for (const p of plan.problems) out(`BLOCKING: ${p}`);
}

const out = (line: string) => process.stdout.write(`${line}\n`);
const sample = (ids: string[]) =>
	ids.length ? ` e.g. ${ids.slice(0, SAMPLE).join(" ")}` : "";

async function dryRun(c: Db, plan: Plan, planFile: string | undefined) {
	for (const [label, found] of await inventory(c, plan.candidates))
		out(
			`  ${label}: ${found ? `${found.total}${sample(found.samples)}` : "table absent"}`,
		);
	if (plan.problems.length) {
		process.exitCode = 1;
		return;
	}
	if (!planFile) return;
	await writeFile(
		planFile,
		`${JSON.stringify({ ids: plan.candidates }, null, 2)}\n`,
	);
	out(
		`plan written to ${planFile}; review it, then re-run with --apply --plan ${planFile}`,
	);
}

async function apply(c: Db, snap: Snapshot, planFile: string, expect: number) {
	const { ids } = JSON.parse(await readFile(planFile, "utf8")) as {
		ids?: unknown;
	};
	if (
		!Array.isArray(ids) ||
		ids.length !== expect ||
		!ids.every((id) => typeof id === "string")
	)
		throw new Error(`${planFile} must list exactly ${expect} account ids`);
	const problems = approve(ids, snap.plan, snap.postsByUser);
	if (problems.length) {
		for (const p of problems) out(`BLOCKING: ${p}`);
		process.exitCode = 1;
		return;
	}
	const media: string[] = [];
	for (const id of ids) {
		await purgeAccount(c, id, media);
		out(`purged ${id}`);
	}
	const left = [...new Set(media)];
	out(`B2 objects left for manual purge: ${left.length}${sample(left)}`);
}

async function main(args: string[]) {
	const expect = Number(option(args, "--expect") ?? 20);
	const gapMs = Number(option(args, "--gap") ?? 120) * 1000;
	const planFile = option(args, "--plan");
	if (!Number.isInteger(expect) || expect < 1 || !(gapMs > 0))
		throw new Error("--expect and --gap take positive numbers");
	const c = connect();
	out(
		`target: ${env("START_APPWRITE_ENDPOINT")} project=${env("START_APPWRITE_PROJECT")} database=${c.databaseId}`,
	);
	const snap = await snapshot(c, expect, gapMs);
	report(snap.plan);
	if (!args.includes("--apply")) return dryRun(c, snap.plan, planFile);
	if (!planFile)
		throw new Error("--apply needs --plan <file> from a reviewed dry run");
	return apply(c, snap, planFile, expect);
}

if (import.meta.main)
	await main(process.argv.slice(2)).catch((error: unknown) => {
		process.stderr.write(
			`${error instanceof Error ? error.message : String(error)}\n`,
		);
		process.exitCode = 1;
	});
