import { describe, expect, setSystemTime, test } from "bun:test";
import { AppwriteException } from "node-appwrite";
import {
	activeAccountsWith,
	lapsedSuspensionsWith,
} from "../src/lib/account-lifecycle-anchor.server";
import {
	reinstateWith,
	type SuspensionServices,
	suspendWith,
	suspensionsWith,
} from "../src/lib/account-suspension.server";
import {
	acceptableEnd,
	ReinstateSchema,
	SuspendSchema,
	suspensionLapsed,
	validateReinstate,
	validateSuspend,
} from "../src/lib/account-suspension-contract";
import { AuthFailure } from "../src/lib/auth-context.server";

const NOW = Date.parse("2026-11-16T12:00:00.000Z");
type Row = Record<string, unknown> & { $id: string; $updatedAt: string };
type Write = {
	kind: "upsert" | "delete";
	table: string;
	id: string;
	data?: object;
};

function fakeDb(seed: Record<string, Record<string, object>> = {}) {
	const tables = new Map<string, Map<string, Row>>();
	let clock = 0;
	const stamp = () => new Date(NOW + ++clock).toISOString();
	const table = (name: string) => {
		if (!tables.has(name)) tables.set(name, new Map());
		return tables.get(name)!;
	};
	for (const [name, rows] of Object.entries(seed))
		for (const [id, data] of Object.entries(rows))
			table(name).set(id, { ...data, $id: id, $updatedAt: stamp() });
	const staged = new Map<string, Write[]>();
	const log = { commits: 0, rollbacks: 0 };
	const notFound = () => new AppwriteException("missing", 404, "row_not_found");
	const ids = (queries: string[]) =>
		queries
			.map((q) => JSON.parse(q))
			.find((q) => q.method === "equal" && q.attribute === "$id")
			?.values as string[];
	const db = {
		getRow: async ({ tableId, rowId }: { tableId: string; rowId: string }) => {
			const row = table(tableId).get(rowId);
			if (!row) throw notFound();
			return { ...row };
		},
		listRows: async ({
			tableId,
			queries,
		}: {
			tableId: string;
			queries: string[];
		}) => ({
			rows: ids(queries)
				.map((id) => table(tableId).get(id))
				.filter(Boolean)
				.map((r) => ({ ...r })),
		}),
		createRow: async (a: {
			tableId: string;
			rowId: string;
			data: object;
			transactionId: string;
		}) => {
			staged
				.get(a.transactionId)!
				.push({ kind: "upsert", table: a.tableId, id: a.rowId, data: a.data });
		},
		updateRow: async (a: {
			tableId: string;
			rowId: string;
			data: object;
			transactionId: string;
		}) => {
			if (!table(a.tableId).has(a.rowId)) throw notFound();
			staged
				.get(a.transactionId)!
				.push({ kind: "upsert", table: a.tableId, id: a.rowId, data: a.data });
		},
		deleteRow: async (a: {
			tableId: string;
			rowId: string;
			transactionId: string;
		}) => {
			staged
				.get(a.transactionId)!
				.push({ kind: "delete", table: a.tableId, id: a.rowId });
		},
		createTransaction: async () => {
			const id = `tx${staged.size + 1}`;
			staged.set(id, []);
			return { $id: id };
		},
		updateTransaction: async (a: {
			transactionId: string;
			commit?: boolean;
			rollback?: boolean;
		}) => {
			const writes = staged.get(a.transactionId) ?? [];
			staged.delete(a.transactionId);
			if (a.rollback) {
				log.rollbacks++;
				return;
			}
			log.commits++;
			for (const w of writes)
				if (w.kind === "delete") table(w.table).delete(w.id);
				else
					table(w.table).set(w.id, {
						...table(w.table).get(w.id),
						...w.data,
						$id: w.id,
						$updatedAt: stamp(),
					});
		},
	};
	return {
		db: db as unknown as SuspensionServices["db"],
		tables,
		table,
		log,
	};
}

function harness(
	options: {
		seed?: Record<string, Record<string, object>>;
		role?: "admin" | "member";
		revoke?: () => Promise<unknown>;
		admins?: string[];
	} = {},
) {
	const fake = fakeDb({
		profiles: { target: {}, admin: {} },
		...options.seed,
	});
	const revoked: string[] = [];
	const s: SuspensionServices = {
		checkOrigin: () => undefined,
		getAdmin: async () => {
			if ((options.role ?? "admin") !== "admin")
				throw new AuthFailure("forbidden");
			return { id: "admin" };
		},
		db: fake.db,
		databaseId: "db",
		revokeSessions: async (userId) => {
			if (options.revoke) await options.revoke();
			revoked.push(userId);
		},
		isAdmin: async (userId) => (options.admins ?? ["admin"]).includes(userId),
		now: () => NOW,
	};
	return { ...fake, s, revoked };
}
const suspend = (data: object) => validateSuspend(data);
const reason = "Repeated harassment";

async function rejects(
	run: Promise<unknown>,
	reasonCode: AuthFailure["reason"],
) {
	const error = await run.catch((e) => e);
	expect(error).toBeInstanceOf(AuthFailure);
	expect((error as AuthFailure).reason).toBe(reasonCode);
}

describe("suspension input", () => {
	test("requires a reason and an exact end timestamp, rejects extra fields", () => {
		expect(
			SuspendSchema.parse({ userId: "u1", reason: "  spam bot " }),
		).toEqual({ userId: "u1", reason: "spam bot", endsAt: null });
		expect(SuspendSchema.safeParse({ userId: "u1", reason: "x" }).success).toBe(
			false,
		);
		expect(
			SuspendSchema.safeParse({
				userId: "u1",
				reason,
				endsAt: "2026-12-01",
			}).success,
		).toBe(false);
		expect(
			SuspendSchema.safeParse({ userId: "u1", reason, role: "admin" }).success,
		).toBe(false);
		expect(SuspendSchema.safeParse({ userId: "../u1", reason }).success).toBe(
			false,
		);
		expect(ReinstateSchema.parse({ userId: "u1" })).toEqual({
			userId: "u1",
			reason: "",
		});
	});
	test("an end date must be in the future and within five years", () => {
		expect(acceptableEnd(null, NOW)).toBe(true);
		expect(acceptableEnd("2026-11-17T00:00:00.000Z", NOW)).toBe(true);
		expect(acceptableEnd("2026-11-16T11:00:00.000Z", NOW)).toBe(false);
		expect(acceptableEnd("2040-01-01T00:00:00.000Z", NOW)).toBe(false);
		expect(suspensionLapsed(null, NOW)).toBe(false);
		expect(suspensionLapsed("2026-11-16T12:00:00.000Z", NOW)).toBe(true);
		expect(suspensionLapsed("2026-11-17T00:00:00.000Z", NOW)).toBe(false);
	});
});

describe("suspend and reinstate", () => {
	test("only an admin may suspend or reinstate", async () => {
		const h = harness({ role: "member" });
		await rejects(
			suspendWith(suspend({ userId: "target", reason }), h.s),
			"forbidden",
		);
		await rejects(
			reinstateWith(validateReinstate({ userId: "target" }), h.s),
			"forbidden",
		);
		expect(h.log.commits).toBe(0);
	});
	test("an admin cannot suspend another admin, and a failed label read fails closed", async () => {
		const h = harness({
			admins: ["admin", "other"],
			seed: { profiles: { target: {}, admin: {}, other: {} } },
		});
		await rejects(
			suspendWith(suspend({ userId: "other", reason }), h.s),
			"forbidden",
		);
		expect(h.log.commits).toBe(0);
		expect(h.revoked).toEqual([]);
		const denied = harness();
		denied.s.isAdmin = () => Promise.reject(new Error("missing scope"));
		await expect(
			suspendWith(suspend({ userId: "target", reason }), denied.s),
		).rejects.toThrow("missing scope");
		expect(denied.log.commits).toBe(0);
	});
	test("an admin cannot suspend themselves or an unknown account", async () => {
		const h = harness();
		await rejects(
			suspendWith(suspend({ userId: "admin", reason }), h.s),
			"forbidden",
		);
		await rejects(
			suspendWith(suspend({ userId: "ghost", reason }), h.s),
			"forbidden",
		);
		await rejects(suspendWith(suspend({ userId: "target" }), h.s), "invalid");
		await rejects(
			suspendWith(
				suspend({
					userId: "target",
					reason,
					endsAt: "2026-11-01T00:00:00.000Z",
				}),
				h.s,
			),
			"invalid",
		);
		expect(h.log.commits).toBe(0);
	});
	test("suspends atomically, audits and revokes sessions", async () => {
		const h = harness();
		const endsAt = "2026-12-01T00:00:00.000Z";
		const r = await suspendWith(
			suspend({ userId: "target", reason, endsAt }),
			h.s,
		);
		expect(r).toEqual({
			userId: "target",
			suspended: true,
			sessionsRevoked: true,
		});
		expect(h.log.commits).toBe(1);
		const anchor = h.table("account_lifecycle_anchors").get("target")!;
		expect(anchor.state).toBe("SUSPENDED");
		const terms = h.table("account_suspensions").get("target")!;
		expect(terms).toMatchObject({ reason, endsAt, actorId: "admin" });
		expect(anchor.operationId).toBe(terms.eventId);
		const events = [...h.table("account_suspension_events").values()];
		expect(events).toEqual([
			expect.objectContaining({
				$id: terms.eventId,
				userId: "target",
				actorId: "admin",
				action: "SUSPEND",
				reason,
				endsAt,
			}),
		]);
		expect(h.revoked).toEqual(["target"]);
		setSystemTime(NOW);
		try {
			const active = await activeAccountsWith(h.db, "db", ["target", "admin"]);
			expect([...active]).toEqual(["admin"]);
		} finally {
			setSystemTime();
		}
		const listed = await suspensionsWith(h.db, "db", ["target", "admin"], NOW);
		expect(listed.get("target")).toMatchObject({ reason, endsAt });
		expect(listed.has("admin")).toBe(false);
	});
	test("a session revocation failure does not undo the suspension", async () => {
		const h = harness({
			revoke: () => Promise.reject(new Error("appwrite down")),
		});
		const r = await suspendWith(suspend({ userId: "target", reason }), h.s);
		expect(r.sessionsRevoked).toBe(false);
		expect(h.table("account_lifecycle_anchors").get("target")!.state).toBe(
			"SUSPENDED",
		);
	});
	test("refuses accounts already suspended or being deleted", async () => {
		const h = harness({
			seed: {
				account_lifecycle_anchors: {
					target: { state: "SUSPENDED" },
					deleting: { state: "PREPARING" },
				},
				account_suspensions: { target: { endsAt: null } },
				profiles: { target: {}, admin: {}, deleting: {} },
			},
		});
		await rejects(
			suspendWith(suspend({ userId: "target", reason }), h.s),
			"forbidden",
		);
		await rejects(
			suspendWith(suspend({ userId: "deleting", reason }), h.s),
			"forbidden",
		);
		await rejects(
			reinstateWith(validateReinstate({ userId: "deleting" }), h.s),
			"forbidden",
		);
	});
	test("reinstates, clears the terms and audits the decision", async () => {
		const h = harness();
		await suspendWith(suspend({ userId: "target", reason }), h.s);
		const r = await reinstateWith(
			validateReinstate({ userId: "target", reason: "Appeal accepted" }),
			h.s,
		);
		expect(r).toEqual({ userId: "target", suspended: false });
		expect(h.table("account_lifecycle_anchors").get("target")!.state).toBe(
			"ACTIVE",
		);
		expect(h.table("account_suspensions").has("target")).toBe(false);
		expect(
			[...h.table("account_suspension_events").values()].map((e) => e.action),
		).toEqual(["SUSPEND", "REINSTATE"]);
		expect([...(await activeAccountsWith(h.db, "db", ["target"]))]).toEqual([
			"target",
		]);
		await rejects(
			reinstateWith(validateReinstate({ userId: "target" }), h.s),
			"forbidden",
		);
	});
	test("a lapsed fixed-term suspension counts as active and can be renewed", async () => {
		const h = harness({
			seed: {
				account_lifecycle_anchors: { target: { state: "SUSPENDED" } },
				account_suspensions: {
					target: { endsAt: "2026-11-01T00:00:00.000Z", reason },
				},
				profiles: { target: {}, admin: {} },
			},
		});
		expect([...(await activeAccountsWith(h.db, "db", ["target"]))]).toEqual([
			"target",
		]);
		expect(
			(await lapsedSuspensionsWith(h.db, "db", ["target"], NOW)).has("target"),
		).toBe(true);
		expect((await suspensionsWith(h.db, "db", ["target"], NOW)).size).toBe(0);
		await suspendWith(suspend({ userId: "target", reason }), h.s);
		expect(h.table("account_suspensions").get("target")!.endsAt).toBeNull();
		expect((await activeAccountsWith(h.db, "db", ["target"])).size).toBe(0);
	});
});
