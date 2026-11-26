import { describe, expect, mock, test } from "bun:test";

mock.module("@tanstack/react-start/server-only", () => ({}));

const { CITY_PLACE_IDS } = await import("../src/lib/directory-catalog");
const { LEVELS } = await import("../src/lib/profile-contract");
const { conversationId: appConversationId } = await import(
	"../src/lib/messaging-db.server"
);
const { buildDemo, CITY_POINTS, conversationId, DEMO_ACCOUNTS, DEMO_LABEL } =
	await import("../scripts/demo-dataset");
const { demoTargetReasons } = await import("../scripts/seed-guard");
const { main, planRemove, applyRemove, planSeed, applySeed } = await import(
	"../scripts/demo-seed"
);
const { tables } = await import("../tools/appwrite-schema/schema.mts");
const { homeV1Columns, homeV1Tables } = await import(
	"../tools/appwrite-schema/home-v1-contract.mts"
);
const { geoV1Columns } = await import(
	"../tools/appwrite-schema/geo-v1-contract.mts"
);
const { scoutV1Columns } = await import(
	"../tools/appwrite-schema/scout-v1-contract.mts"
);
const { scoutingV1Columns, scoutingV1Tables } = await import(
	"../tools/appwrite-schema/scouting-v1-contract.mts"
);
const { scoutingV2Columns, scoutingV2Tables } = await import(
	"../tools/appwrite-schema/scouting-v2-contract.mts"
);
const { profileV2Definition } = await import(
	"../tools/appwrite-schema/profile-v2-contract.mts"
);
const { lifecycleTables } = await import(
	"../tools/appwrite-schema/lifecycle-v1-contract.mts"
);
const { messagingDefinition } = await import(
	"../tools/appwrite-schema/messaging.mts"
);
type Store = import("../scripts/demo-seed").Store;
type DemoRow = import("../scripts/demo-dataset").DemoRow;

const now = new Date("2026-11-26T10:00:00.000Z");
const demo = buildDemo(now);
const table = (id: string) => demo.rows.filter((r) => r.tableId === id);
const SCHEMAS = [
	"home-v1",
	"geo-v1",
	"scout-v1",
	"scouting-v1",
	"scouting-v2",
	"messaging-v1",
];

type Def = {
	type: string;
	required?: boolean;
	size?: number;
	array?: boolean;
	elements?: readonly string[];
};
type Columns = Record<string, Record<string, Def>>;
function provisionedColumns() {
	const columns: Columns = {};
	const add = (table: string, c: object) => {
		columns[table] = { ...columns[table], ...(c as Record<string, Def>) };
	};
	for (const source of [
		tables,
		homeV1Columns,
		homeV1Tables,
		geoV1Columns,
		scoutV1Columns,
		scoutingV1Columns,
		scoutingV1Tables,
		scoutingV2Columns,
		scoutingV2Tables,
		lifecycleTables,
		messagingDefinition,
	])
		for (const [table, d] of Object.entries(source))
			add(table, (d as { columns: object }).columns);
	for (const [table, c] of Object.entries(profileV2Definition)) add(table, c);
	return columns;
}
function valueProblems(name: string, def: Def, value: unknown) {
	const problems: string[] = [];
	if (def.type === "point")
		return Array.isArray(value) ? [] : [`${name} point`];
	if (Array.isArray(value) !== (def.array === true))
		problems.push(`${name} array shape`);
	for (const x of [value].flat()) {
		if (def.elements && !def.elements.includes(String(x)))
			problems.push(`${name} enum ${x}`);
		if (def.size && String(x).length > def.size)
			problems.push(`${name} too long`);
	}
	return problems;
}
function rowProblems(row: DemoRow, known: Record<string, Def>) {
	const problems = Object.keys(row.data)
		.filter((k) => !(k in known))
		.map((k) => `${row.tableId}.${k} unknown`);
	for (const [k, def] of Object.entries(known)) {
		const value = row.data[k];
		if (value == null) {
			if (def.required !== false) problems.push(`${row.tableId}.${k} required`);
		} else problems.push(...valueProblems(`${row.tableId}.${k}`, def, value));
	}
	return problems;
}

describe("demo dataset", () => {
	test("has the accounts and interactions the demo script walks through", () => {
		const types = DEMO_ACCOUNTS.map((a) => a.userType);
		expect(types.filter((t) => t === "PLAYER")).toHaveLength(5);
		expect(types.filter((t) => t === "COACH")).toHaveLength(1);
		expect(types.filter((t) => t === "CLUB")).toHaveLength(1);
		expect(types.filter((t) => t === "RECRUITER")).toHaveLength(1);
		expect(demo.users).toHaveLength(8);
		for (const t of ["profiles", "private_profiles", "profile_locations"])
			expect(table(t)).toHaveLength(8);
		expect(table("posts").length).toBeGreaterThanOrEqual(10);
		expect(table("posts").length).toBeLessThanOrEqual(20);
		expect(table("follows")).toHaveLength(11);
		expect(table("likes")).toHaveLength(15);
		expect(table("comments")).toHaveLength(6);
		expect(table("messages")).toHaveLength(2);
		expect(table("message_conversations")).toHaveLength(1);
	});

	test("ids are unique, short enough for Appwrite and reproducible", () => {
		const keys = demo.rows.map((r) => `${r.tableId}/${r.rowId}`);
		expect(new Set(keys).size).toBe(keys.length);
		for (const r of demo.rows) expect(r.rowId.length).toBeLessThanOrEqual(36);
		for (const u of demo.users) {
			expect(u.id).toStartWith("demo-");
			expect(u.email).toEndWith("@demo.example.com");
		}
		expect(buildDemo(now)).toEqual(demo);
		const later = buildDemo(new Date(now.getTime() + 86_400_000));
		expect(later.rows.map((r) => r.rowId)).toEqual(
			demo.rows.map((r) => r.rowId),
		);
	});

	test("every reference points at a demo row", () => {
		const users = new Set(demo.users.map((u) => u.id));
		const posts = new Set(table("posts").map((r) => r.rowId));
		for (const r of table("posts"))
			expect(users).toContain(String(r.data.userId));
		for (const r of table("follows")) {
			expect(users).toContain(String(r.data.followerId));
			expect(users).toContain(String(r.data.followingId));
			expect(r.data.followerId).not.toBe(r.data.followingId);
		}
		for (const r of [...table("likes"), ...table("comments")]) {
			expect(users).toContain(String(r.data.userId));
			expect(posts).toContain(String(r.data.postId));
		}
		const pairs = table("follows").map(
			(r) => `${r.data.followerId}>${r.data.followingId}`,
		);
		expect(new Set(pairs).size).toBe(pairs.length);
	});

	test("posts are published, recent and never older than their author", () => {
		const joined = new Map(
			table("profiles").map((r) => [r.rowId, String(r.data.createdAt)]),
		);
		for (const r of table("posts")) {
			expect(r.data.status).toBe("PUBLISHED");
			const created = String(r.data.createdAt);
			expect(created >= String(joined.get(String(r.data.userId)))).toBe(true);
			expect(created <= now.toISOString()).toBe(true);
			expect(Date.parse(created)).toBeGreaterThan(
				now.getTime() - 15 * 86_400_000,
			);
		}
		for (const r of [...table("likes"), ...table("comments")]) {
			const post = table("posts").find((p) => p.rowId === r.data.postId);
			expect(String(r.data.createdAt) >= String(post?.data.createdAt)).toBe(
				true,
			);
		}
	});

	test("profiles are geolocated in their city and scoutable", () => {
		for (const a of DEMO_ACCOUNTS) {
			const profile = table("profiles").find((r) => r.rowId === a.id);
			const location = table("profile_locations").find((r) => r.rowId === a.id);
			expect(profile?.data.cityId).toBe(CITY_PLACE_IDS[a.city]);
			expect(location?.data.cityLocation).toEqual(CITY_POINTS[a.city]);
			if (a.level) expect(LEVELS).toContain(a.level);
			expect(profile?.data.isOnboarded).toBe(true);
		}
		const claire = DEMO_ACCOUNTS.find((a) => a.userType === "RECRUITER");
		const scout = table("private_profiles").find((r) => r.rowId === claire?.id);
		expect(scout?.data.scoutVerification).toBe("VERIFIED");
		expect(
			table("profiles").find((r) => r.rowId === claire?.id)?.data.verifiedAt,
		).not.toBeNull();
		for (const r of [
			...table("private_profiles"),
			...table("profile_locations"),
		])
			expect(r.permissions).not.toContain('read("any")');
	});

	test("every row fits the provisioned Appwrite columns", () => {
		const columns = provisionedColumns();
		const problems = demo.rows.flatMap((r) =>
			rowProblems(r, columns[r.tableId] ?? {}),
		);
		expect(problems).toEqual([]);
	});

	test("the conversation id is the one the app computes", () => {
		const [row] = table("message_conversations");
		const { participantA, participantB } = row?.data ?? {};
		expect(row?.rowId).toBe(
			appConversationId(String(participantA), String(participantB)),
		);
		expect(conversationId("b", "a")).toBe(appConversationId("a", "b"));
		const latest = table("messages").at(-1);
		expect(row?.data.latestId).toBe(latest?.rowId);
	});

	test("uses fictional names only", () => {
		const names = DEMO_ACCOUNTS.map((a) => a.name);
		expect(names).toEqual([
			"Yanis Belkacem",
			"Lucas Ferrand",
			"Moussa Diakhaby",
			"Théo Garnier",
			"Inès Morel",
			"Karim Saïdi",
			"AS Calanques FC",
			"Claire Dubreuil",
		]);
	});
});

describe("demo target guard", () => {
	const remote = "https://appwrite.staging.example.com/v1";
	const ok = {
		START_APPWRITE_ENDPOINT: remote,
		NFE_DEMO_SEED_CONFIRM: "1",
	};

	test("a loopback endpoint needs no flag", () => {
		expect(
			demoTargetReasons("http://127.0.0.1:19549/v1", undefined, {}),
		).toEqual([]);
		expect(demoTargetReasons("http://localhost/v1", undefined, {})).toEqual([]);
	});

	test("a remote endpoint needs the matching target and confirmation", () => {
		expect(
			demoTargetReasons(remote, "appwrite.staging.example.com", ok),
		).toEqual([]);
		expect(
			demoTargetReasons(remote, "APPWRITE.staging.example.com", ok),
		).toEqual([]);
		expect(demoTargetReasons(remote, undefined, ok).join()).toContain(
			"pass --target=appwrite.staging.example.com",
		);
		expect(
			demoTargetReasons(remote, "appwrite.nfe-foot.com", ok).join(),
		).toContain("does not match");
		expect(
			demoTargetReasons(remote, "appwrite.staging.example.com", {
				...ok,
				NFE_DEMO_SEED_CONFIRM: "yes",
			}),
		).toEqual(["NFE_DEMO_SEED_CONFIRM=1 is not set"]);
		expect(
			demoTargetReasons(remote, "appwrite.staging.example.com", {
				...ok,
				START_APPWRITE_ENDPOINT: "https://appwrite.nfe-foot.com/v1",
			}).join(),
		).toContain("START_APPWRITE_ENDPOINT does not target");
	});

	test("production markers and malformed endpoints are refused", () => {
		expect(demoTargetReasons("nope", undefined, {})).toEqual([
			"endpoint is not a valid URL",
		]);
		expect(
			demoTargetReasons("http://127.0.0.1/v1", undefined, {
				COOLIFY_FQDN: "x",
			}),
		).toEqual(["COOLIFY_FQDN is set"]);
	});
});

type Fake = Store & {
	users: Map<string, { labels: string[]; email: string }>;
	rows: Map<string, DemoRow>;
	writes: number;
	purged: string[];
};
function fakeStore(schemas = SCHEMAS): Fake {
	const users = new Map<string, { labels: string[]; email: string }>();
	const rows = new Map<string, DemoRow>();
	const key = (t: string, id: string) => `${t}/${id}`;
	const fake: Fake = {
		users,
		rows,
		writes: 0,
		purged: [],
		schemaApplied: async (v) => schemas.includes(v),
		user: async (id) => users.get(id) ?? null,
		createUser: async (u) => {
			fake.writes++;
			users.set(u.id, { labels: [], email: u.email });
		},
		labelUser: async (id, labels) => {
			fake.writes++;
			const user = users.get(id);
			if (user) user.labels = labels;
		},
		setPassword: async () => {
			fake.writes++;
		},
		row: async (t, id) => rows.get(key(t, id))?.data ?? null,
		idsWhere: async (t, field, value) =>
			[...rows.values()]
				.filter((r) => r.tableId === t && r.data[field] === value)
				.map((r) => r.rowId),
		createRow: async (r) => {
			fake.writes++;
			if (rows.has(key(r.tableId, r.rowId))) return "exists";
			rows.set(key(r.tableId, r.rowId), r);
			return "created";
		},
		updateRow: async (r) => {
			fake.writes++;
			rows.set(key(r.tableId, r.rowId), r);
		},
		purge: async (id) => {
			fake.writes++;
			fake.purged.push(id);
			users.delete(id);
			for (const [k, r] of rows)
				if (r.rowId === id || r.data.userId === id) rows.delete(k);
			return [];
		},
	};
	return fake;
}
const local = { START_APPWRITE_ENDPOINT: "http://127.0.0.1:19549/v1" };
const quiet = () => {
	const write = process.stdout.write;
	const lines: string[] = [];
	process.stdout.write = ((s: string) => {
		lines.push(s);
		return true;
	}) as typeof process.stdout.write;
	return { lines, restore: () => (process.stdout.write = write) };
};
async function run(
	args: string[],
	store: Store,
	env: Record<string, string> = local,
) {
	const out = quiet();
	try {
		await main(args, env, () => store, now);
	} finally {
		out.restore();
	}
	return out.lines.join("");
}

describe("demo seed", () => {
	test("dry run is the default and writes nothing", async () => {
		const store = fakeStore();
		const output = await run([], store);
		expect(store.writes).toBe(0);
		expect(output).toContain("Dry run");
		expect(output).toContain("users: create 8, update 0");
	});

	test("a refused target never opens a connection", async () => {
		let connected = false;
		await expect(
			main(
				["--apply"],
				{ START_APPWRITE_ENDPOINT: "https://appwrite.nfe-foot.com/v1" },
				() => {
					connected = true;
					return fakeStore();
				},
			),
		).rejects.toThrow("Refusing to seed demo content");
		expect(connected).toBe(false);
	});

	test("apply is idempotent: a re-run updates the same rows", async () => {
		const store = fakeStore();
		await run(["--apply"], store);
		const first = new Map(store.rows);
		expect(store.rows.size).toBe(demo.rows.length);
		expect(
			[...store.users.values()].every((u) => u.labels.includes(DEMO_LABEL)),
		).toBe(true);
		const output = await run(["seed", "--apply"], store);
		expect(output).toContain("users: create 0, update 8");
		expect(store.rows.size).toBe(first.size);
		expect([...store.rows.keys()].sort()).toEqual([...first.keys()].sort());
	});

	test("a missing schema or a foreign account blocks the seed", async () => {
		const noGeo = fakeStore(SCHEMAS.filter((s) => s !== "geo-v1"));
		await expect(run(["--apply"], noGeo)).rejects.toThrow(
			"schema geo-v1 is not applied",
		);
		expect(noGeo.writes).toBe(0);

		const taken = fakeStore();
		taken.users.set("demo-yanis-belkacem", {
			labels: [],
			email: "yanis@club.example.org",
		});
		await expect(run(["--apply"], taken)).rejects.toThrow(
			"demo-yanis-belkacem exists and is not a demo account",
		);
		expect(taken.writes).toBe(0);
	});

	test("a profile name held by a real account blocks the seed", async () => {
		const store = fakeStore();
		store.rows.set("profiles/real-1", {
			tableId: "profiles",
			rowId: "real-1",
			data: { name: "Yanis Belkacem" },
			permissions: [],
		});
		const plan = await planSeed(store, demo);
		expect(plan.problems).toEqual([
			'profiles.name "Yanis Belkacem" is taken by real-1',
		]);
		await expect(applySeed(store, demo, plan, undefined)).rejects.toThrow(
			"Seed blocked",
		);
	});

	test("remove only purges labelled demo accounts", async () => {
		const store = fakeStore();
		await run(["--apply"], store);
		const dry = await run(["remove"], store);
		expect(store.purged).toEqual([]);
		expect(dry).toContain("Dry run");
		await run(["remove", "--apply"], store);
		expect(store.purged.sort()).toEqual(DEMO_ACCOUNTS.map((a) => a.id).sort());
		expect(store.users.size).toBe(0);

		const foreign = fakeStore();
		foreign.users.set("demo-lucas-ferrand", {
			labels: ["admin"],
			email: "lucas@club.example.org",
		});
		const plan = await planRemove(foreign);
		expect(plan.problems).toEqual(["demo-lucas-ferrand is not a demo account"]);
		await expect(applyRemove(foreign, plan)).rejects.toThrow("Removal blocked");
		expect(foreign.purged).toEqual([]);
	});

	test("a run that died before labelling a user resumes and removes it", async () => {
		const store = fakeStore();
		store.users.set("demo-ines-morel", {
			labels: [],
			email: "ines.morel@demo.example.com",
		});
		await run(["--apply"], store);
		expect(store.users.get("demo-ines-morel")?.labels).toEqual([DEMO_LABEL]);

		const partial = fakeStore();
		partial.users.set("demo-ines-morel", {
			labels: [],
			email: "ines.morel@demo.example.com",
		});
		expect((await planRemove(partial)).accounts).toEqual(["demo-ines-morel"]);
	});

	test("unknown arguments are rejected", async () => {
		await expect(run(["--aply"], fakeStore())).rejects.toThrow(
			"Unknown argument: --aply",
		);
	});
});
