import { describe, expect, test } from "bun:test";
import type { TablesDB } from "node-appwrite";
import { AppwriteException } from "node-appwrite";
import { describeFailure } from "../server/failures";
import { cleanup, eraseBatch } from "../src/lib/account-deletion-steps.server";
import { gatherExport } from "../src/lib/account-export.server";
import { buildExportDocument } from "../src/lib/account-export-document";
import { AuthFailure } from "../src/lib/auth-context.server";
import { Failure, messagingReason } from "../src/lib/messaging-db.server";
import { REPORT_QUOTA } from "../src/lib/moderation-contract";
import {
	type BlockServices,
	blockedAmongWith,
	createContentReportWith,
	decideContentReportWith,
	listBlocksWith,
	type ReportServices,
	setBlockWith,
} from "../src/lib/safety.server";
import { BLOCK_LIMIT } from "../src/lib/safety-contract";
import {
	validateBlock,
	validateBlockList,
	validateContentDecision,
	validateContentReport,
} from "../src/lib/safety-input";

const NOW = Date.parse("2026-11-16T12:00:00.000Z");
type Row = Record<string, unknown> & { $id: string; $updatedAt: string };
type Q = { method: string; attribute?: string; values?: unknown[] };
const parse = (q: unknown): Q =>
	typeof q === "string" ? JSON.parse(q) : (q as Q);
function matches(row: Row, raw: unknown): boolean {
	const q = parse(raw);
	const values = q.values ?? [];
	switch (q.method) {
		case "equal":
			return values.includes(row[q.attribute!]);
		case "greaterThanEqual":
			return String(row[q.attribute!]) >= String(values[0]);
		case "and":
			return values.every((v) => matches(row, v));
		case "or":
			return values.some((v) => matches(row, v));
		default:
			return true;
	}
}

function fakeDb(seed: Record<string, Record<string, object>> = {}) {
	const tables = new Map<string, Map<string, Row>>();
	let clock = 0,
		missing = new Set<string>();
	const stamp = () => new Date(NOW + ++clock).toISOString();
	const table = (name: string) => {
		if (missing.has(name))
			throw new AppwriteException("missing", 404, "table_not_found");
		if (!tables.has(name)) tables.set(name, new Map());
		return tables.get(name)!;
	};
	for (const [name, rows] of Object.entries(seed))
		for (const [id, data] of Object.entries(rows))
			table(name).set(id, { ...data, $id: id, $updatedAt: stamp() });
	const staged = new Map<string, (() => void)[]>();
	const apply = (tx: string | undefined, write: () => void) =>
		tx ? staged.get(tx)!.push(write) : write();
	const db = {
		getRow: async (a: { tableId: string; rowId: string }) => {
			const row = table(a.tableId).get(a.rowId);
			if (!row) throw new AppwriteException("missing", 404, "row_not_found");
			return { ...row };
		},
		listRows: async (a: { tableId: string; queries: string[] }) => {
			const filters = a.queries
				.map(parse)
				.filter((q) =>
					["equal", "greaterThanEqual", "and", "or"].includes(q.method),
				);
			const rows = [...table(a.tableId).values()].filter((r) =>
				filters.every((f) => matches(r, f)),
			);
			const limit = a.queries.map(parse).find((q) => q.method === "limit");
			return {
				total: rows.length,
				rows: rows
					.slice(0, limit ? Number(limit.values?.[0]) : undefined)
					.map((r) => ({ ...r })),
			};
		},
		createRow: async (a: {
			tableId: string;
			rowId: string;
			data: object;
			transactionId?: string;
		}) =>
			apply(a.transactionId, () =>
				table(a.tableId).set(a.rowId, {
					...a.data,
					$id: a.rowId,
					$updatedAt: stamp(),
				}),
			),
		updateRow: async (a: {
			tableId: string;
			rowId: string;
			data: object;
			transactionId?: string;
		}) =>
			apply(a.transactionId, () =>
				table(a.tableId).set(a.rowId, {
					...table(a.tableId).get(a.rowId)!,
					...a.data,
					$updatedAt: stamp(),
				}),
			),
		deleteRow: async (a: {
			tableId: string;
			rowId: string;
			transactionId?: string;
		}) => apply(a.transactionId, () => table(a.tableId).delete(a.rowId)),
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
			if (a.commit) for (const w of writes) w();
		},
	};
	return {
		db: db as unknown as BlockServices["db"],
		rows: (name: string) => [...table(name).values()],
		drop: (name: string) => {
			missing = new Set([...missing, name]);
		},
	};
}

const profiles = {
	A: { isOnboarded: true },
	B: { isOnboarded: true },
};
function blockHarness(seed: Record<string, Record<string, object>> = {}) {
	const f = fakeDb(seed);
	const fenced: string[][] = [];
	const s: BlockServices = {
		checkOrigin: () => undefined,
		viewer: async () => ({ id: "A" }),
		db: f.db,
		databaseId: "db",
		visible: async (id) => id in profiles,
		profiles: async (ids) =>
			new Map(ids.map((id) => [id, { name: `name-${id}`, image: null }])),
		fence: async (_tx, ids) => fenced.push(ids),
		now: () => NOW,
	};
	return { ...f, s, fenced };
}
async function reason(run: Promise<unknown>) {
	try {
		await run;
	} catch (e) {
		if (e instanceof AuthFailure) return e.reason;
		throw e;
	}
	return "resolved";
}

describe("safety input", () => {
	test("block and report boundaries reject forged fields", () => {
		expect(
			validateBlock({ id: "B", blocked: true, blockerId: "X" }).valid,
		).toBe(false);
		expect(validateBlock({ id: "../x", blocked: true }).valid).toBe(false);
		expect(validateBlockList({})).toEqual({
			valid: true,
			data: { cursor: null },
		});
		expect(
			validateContentReport({
				targetType: "POST",
				targetId: "B",
				reason: "SPAM",
			}).valid,
		).toBe(false);
		expect(
			validateContentReport({
				targetType: "USER",
				targetId: "B",
				reason: "SPAM",
				details: "x".repeat(2001),
			}).valid,
		).toBe(false);
		expect(
			validateContentReport({
				targetType: "MESSAGE",
				targetId: "m1",
				reason: "SPAM",
				userId: "X",
			}).valid,
		).toBe(false);
		expect(
			validateContentDecision({
				reportId: "r1",
				operation: "delete",
				version: "2026-11-16T12:00:00.000+00:00",
			}).valid,
		).toBe(false);
	});
});

describe("block relationships", () => {
	test("blockedAmong sees both directions and tolerates a missing table", async () => {
		const f = fakeDb({
			blocks: {
				b1: { blockerId: "A", blockedId: "B" },
				b2: { blockerId: "C", blockedId: "A" },
				b3: { blockerId: "D", blockedId: "E" },
			},
		});
		const hidden = await blockedAmongWith(f.db, "db", "A", [
			"A",
			"B",
			"C",
			"D",
			"E",
		]);
		expect([...hidden].sort()).toEqual(["B", "C"]);
		f.drop("blocks");
		expect((await blockedAmongWith(f.db, "db", "A", ["B"])).size).toBe(0);
	});

	test("a half-migrated blocks table fails closed and logs the Appwrite type", async () => {
		const schema = new AppwriteException(
			"Invalid query: Attribute not found in schema: blockerId",
			400,
			"general_query_invalid",
		);
		const db = {
			listRows: async () => {
				throw schema;
			},
		} as unknown as Pick<TablesDB, "listRows">;
		const failure = await blockedAmongWith(db, "db", "A", ["B"]).catch(
			(e: unknown) => e,
		);
		expect(failure).toBe(schema);
		expect(describeFailure("feed", failure)).toMatchObject({
			module: "feed",
			name: "AppwriteException",
			code: 400,
			type: "general_query_invalid",
		});
	});

	test("messaging leaves unavailable unmapped so its guard logs the cause", () => {
		expect(messagingReason(new AuthFailure("unavailable"))).toBeUndefined();
		expect(messagingReason(new Failure("unavailable"))).toBeUndefined();
		expect(messagingReason(new AuthFailure("credentials"))).toBe(
			"unauthorized",
		);
		expect(messagingReason(new Failure("forbidden"))).toBe("forbidden");
	});

	test("blocking removes follows both ways, is idempotent and reversible", async () => {
		const h = blockHarness({
			profiles,
			follows: {
				f1: { followerId: "A", followingId: "B" },
				f2: { followerId: "B", followingId: "A" },
				f3: { followerId: "A", followingId: "C" },
			},
		});
		const input = validateBlock({ id: "B", blocked: true });
		expect(await setBlockWith(input, h.s)).toEqual({
			targetId: "B",
			blocked: true,
		});
		expect(h.rows("blocks")).toHaveLength(1);
		expect(h.rows("blocks")[0]).toMatchObject({
			blockerId: "A",
			blockedId: "B",
		});
		expect(h.rows("follows").map((r) => r.$id)).toEqual(["f3"]);
		expect(h.fenced).toEqual([["A", "B"]]);
		await setBlockWith(input, h.s);
		expect(h.rows("blocks")).toHaveLength(1);
		const page = await listBlocksWith(validateBlockList({}), h.s);
		expect(page.accounts.map((a) => [a.id, a.name])).toEqual([["B", "name-B"]]);
		await setBlockWith(validateBlock({ id: "B", blocked: false }), h.s);
		expect(h.rows("blocks")).toHaveLength(0);
	});

	test("self, invisible and over-limit blocks are refused", async () => {
		const h = blockHarness({ profiles });
		expect(
			await reason(
				setBlockWith(validateBlock({ id: "A", blocked: true }), h.s),
			),
		).toBe("forbidden");
		expect(
			await reason(
				setBlockWith(validateBlock({ id: "Z", blocked: true }), h.s),
			),
		).toBe("forbidden");
		expect(
			await reason(setBlockWith(validateBlock({ id: 1, blocked: true }), h.s)),
		).toBe("invalid");
		const full = blockHarness({
			profiles,
			blocks: Object.fromEntries(
				Array.from({ length: BLOCK_LIMIT }, (_, i) => [
					`b${i}`,
					{ blockerId: "A", blockedId: `x${i}` },
				]),
			),
		});
		expect(
			await reason(
				setBlockWith(validateBlock({ id: "B", blocked: true }), full.s),
			),
		).toBe("forbidden");
	});
});

function reportHarness(seed: Record<string, Record<string, object>> = {}) {
	const f = fakeDb(seed);
	const s: ReportServices = {
		checkOrigin: () => undefined,
		viewer: async () => ({ id: "A" }),
		db: f.db,
		databaseId: "db",
		resolve: async (_type, id) => {
			if (id === "hidden") throw new AuthFailure("forbidden");
			return { userId: id === "mine" ? "A" : "B", excerpt: "text" };
		},
		fence: async () => undefined,
		now: () => NOW,
	};
	return { ...f, s };
}
const report = (targetId: string, targetType = "COMMENT") =>
	validateContentReport({ targetType, targetId, reason: "SPAM" });

describe("content reports", () => {
	test("a report is stored once, admin-only, and duplicates are replays", async () => {
		const h = reportHarness();
		expect(await createContentReportWith(report("c1"), h.s)).toEqual({
			created: true,
			limited: false,
		});
		expect(h.rows("content_reports")[0]).toMatchObject({
			targetType: "COMMENT",
			targetId: "c1",
			targetUserId: "B",
			userId: "A",
			status: "PENDING",
			excerpt: "text",
			details: null,
		});
		expect(await createContentReportWith(report("c1"), h.s)).toEqual({
			created: false,
			limited: false,
		});
		expect(h.rows("content_reports")).toHaveLength(1);
	});

	test.each(["transaction_conflict", "account_anchor_conflict"])(
		"a report survives a concurrent %s instead of passing for a duplicate",
		async (type) => {
			const h = reportHarness();
			let attempts = 0;
			h.s.fence = async () => {
				if (++attempts < 3) throw new AppwriteException("busy", 409, type);
			};
			expect(await createContentReportWith(report("c1"), h.s)).toEqual({
				created: true,
				limited: false,
			});
			expect(attempts).toBe(3);
			expect(h.rows("content_reports")).toHaveLength(1);
		},
	);

	test("a conflict caused by the same report filed twice is a replay", async () => {
		const h = reportHarness();
		h.s.fence = async () => {
			await h.db.createRow({
				databaseId: "db",
				tableId: "content_reports",
				rowId: "twin",
				data: { targetType: "COMMENT", targetId: "c1", userId: "A" },
			});
			throw new AppwriteException("twin", 409, "row_already_exists");
		};
		expect(await createContentReportWith(report("c1"), h.s)).toEqual({
			created: false,
			limited: false,
		});
		expect(h.rows("content_reports")).toHaveLength(1);
	});

	test("a lasting conflict fails instead of claiming the report exists", async () => {
		const h = reportHarness();
		h.s.fence = async () => {
			throw new AppwriteException("busy", 409, "transaction_conflict");
		};
		await expect(
			createContentReportWith(report("c1"), h.s),
		).rejects.toMatchObject({ code: 409 });
		expect(h.rows("content_reports")).toHaveLength(0);
	});

	test("own and invisible targets are refused, the hourly quota applies", async () => {
		const h = reportHarness();
		expect(
			await reason(createContentReportWith(report("mine", "USER"), h.s)),
		).toBe("forbidden");
		expect(
			await reason(createContentReportWith(report("hidden", "MESSAGE"), h.s)),
		).toBe("forbidden");
		const recent = new Date(NOW - 60_000).toISOString();
		const busy = reportHarness({
			content_reports: Object.fromEntries(
				Array.from({ length: REPORT_QUOTA.count }, (_, i) => [
					`r${i}`,
					{ userId: "A", targetId: `t${i}`, createdAt: recent },
				]),
			),
		});
		expect(await createContentReportWith(report("c9"), busy.s)).toEqual({
			created: false,
			limited: true,
		});
	});

	test("decisions require an admin and the current version", async () => {
		const h = reportHarness({
			content_reports: { r1: { userId: "B", status: "PENDING" } },
		});
		const version = String(h.rows("content_reports")[0]?.$updatedAt);
		const services = (role: "admin" | "member") => ({
			checkOrigin: () => undefined,
			admin: async () => {
				if (role !== "admin") throw new AuthFailure("forbidden");
				return { id: "ADM" };
			},
			db: h.db,
			databaseId: "db",
			fence: async () => undefined,
			purge: async () => undefined,
		});
		const decision = (v: string) =>
			validateContentDecision({
				reportId: "r1",
				operation: "dismiss",
				version: v,
			});
		expect(
			await reason(
				decideContentReportWith(decision(version), services("member")),
			),
		).toBe("forbidden");
		expect(
			await reason(
				decideContentReportWith(
					decision("2020-01-01T00:00:00.000+00:00"),
					services("admin"),
				),
			),
		).toBe("forbidden");
		expect(h.rows("content_reports")[0]?.status).toBe("PENDING");
		await decideContentReportWith(decision(version), services("admin"));
		expect(h.rows("content_reports")[0]?.status).toBe("DISMISSED");
	});

	const reportedImage = (
		messages: Record<string, Record<string, unknown>>,
		reports = ["r1"],
	) => {
		const h = reportHarness({
			messages,
			message_images: {
				m1: { assetId: "pic", fromUserId: "B", toUserId: "A" },
			},
			media_assets: {
				pic: { kind: "message", state: "ATTACHED", versionId: "v1" },
			},
			content_reports: Object.fromEntries(
				reports.map((id) => [
					id,
					{
						userId: "A",
						targetType: "MESSAGE",
						targetId: "m1",
						status: "PENDING",
					},
				]),
			),
		});
		const purged: string[] = [];
		const decide = (
			reportId: string,
			operation: "review" | "dismiss" | "removeImage",
		) =>
			decideContentReportWith(
				validateContentDecision({
					reportId,
					operation,
					version: String(
						h.rows("content_reports").find((r) => r.$id === reportId)
							?.$updatedAt,
					),
				}),
				{
					checkOrigin: () => undefined,
					admin: async () => ({ id: "ADM" }),
					db: h.db,
					databaseId: "db",
					fence: async () => undefined,
					purge: async (id: string) => {
						purged.push(id);
					},
				},
			);
		return { h, purged, decide };
	};

	test("a moderator can remove a reported image and keep the message", async () => {
		const f = reportedImage({ m1: { fromUserId: "B", toUserId: "A" } });
		await f.decide("r1", "removeImage");
		expect(f.purged).toEqual(["pic"]);
		expect(f.h.rows("message_images")).toHaveLength(0);
		expect(f.h.rows("messages")).toHaveLength(1);
		expect(f.h.rows("media_assets")[0]?.state).not.toBe("ATTACHED");
		expect(f.h.rows("content_reports")[0]?.status).toBe("REVIEWED");
	});

	test("closing a report keeps the image of a message that still exists", async () => {
		const f = reportedImage({ m1: { fromUserId: "B", toUserId: "A" } });
		await f.decide("r1", "dismiss");
		expect(f.purged).toEqual([]);
		expect(f.h.rows("message_images")).toHaveLength(1);
	});

	test("the image of a deleted message goes with its last open report", async () => {
		const f = reportedImage({}, ["r1", "r2"]);
		await f.decide("r1", "review");
		expect(f.purged).toEqual([]);
		expect(f.h.rows("message_images")).toHaveLength(1);
		await f.decide("r2", "dismiss");
		expect(f.purged).toEqual(["pic"]);
		expect(f.h.rows("message_images")).toHaveLength(0);
	});
});

describe("account lifecycle", () => {
	test("deletion drops blocks both ways and anonymizes filed reports", async () => {
		const f = fakeDb({
			account_lifecycle_operations: {
				op: { phase: "ERASE", step: 0 },
			},
			blocks: {
				b1: { blockerId: "A", blockedId: "B" },
				b2: { blockerId: "C", blockedId: "A" },
				b3: { blockerId: "B", blockedId: "C" },
			},
			content_reports: {
				filed: { userId: "A", targetUserId: "B", status: "PENDING" },
				about: { userId: "B", targetUserId: "A", status: "PENDING" },
				other: { userId: "B", targetUserId: "C", status: "PENDING" },
			},
		});
		const db = f.db as unknown as TablesDB;
		let step = cleanup.findIndex(
			([t, c]) => t === "blocks" && c === "blockerId",
		);
		for (let guard = 0; guard < 10; guard++) {
			await db.updateRow({
				databaseId: "db",
				tableId: "account_lifecycle_operations",
				rowId: "op",
				data: {
					step,
					token: "t",
					leaseUntil: new Date(Date.now() + 60_000).toISOString(),
				},
			});
			const op = await db.getRow({
				databaseId: "db",
				tableId: "account_lifecycle_operations",
				rowId: "op",
			});
			if (op.phase === "POSTS") break;
			await eraseBatch(db, "db", op, "t", "A");
			step = Number(
				(
					await db.getRow({
						databaseId: "db",
						tableId: "account_lifecycle_operations",
						rowId: "op",
					})
				).step,
			);
		}
		expect(f.rows("blocks").map((r) => r.$id)).toEqual(["b3"]);
		const reports = Object.fromEntries(
			f.rows("content_reports").map((r) => [r.$id, r]),
		);
		expect(Object.keys(reports).sort()).toEqual(["filed", "other"]);
		expect(reports.filed).toMatchObject({
			userId: null,
			targetUserId: "B",
			status: "PENDING",
		});
		expect(reports.other).toMatchObject({ userId: "B" });
	});

	test("deletion completes when the safety schema was never applied", async () => {
		const f = fakeDb({
			account_lifecycle_operations: { op: { phase: "ERASE", step: 0 } },
		});
		f.drop("blocks");
		f.drop("content_reports");
		const db = f.db as unknown as TablesDB;
		const step = cleanup.findIndex(([t]) => t === "blocks");
		await db.updateRow({
			databaseId: "db",
			tableId: "account_lifecycle_operations",
			rowId: "op",
			data: {
				step,
				token: "t",
				leaseUntil: new Date(Date.now() + 60_000).toISOString(),
			},
		});
		const op = await db.getRow({
			databaseId: "db",
			tableId: "account_lifecycle_operations",
			rowId: "op",
		});
		await eraseBatch(db, "db", op, "t", "A");
		expect(
			Number(
				(
					await db.getRow({
						databaseId: "db",
						tableId: "account_lifecycle_operations",
						rowId: "op",
					})
				).step,
			),
		).toBe(step + 1);
	});

	test("the export lists own blocks and filed reports, never others' words", async () => {
		const f = fakeDb({
			blocks: {
				b1: { blockerId: "A", blockedId: "B", createdAt: "2026-11-01" },
				b2: { blockerId: "C", blockedId: "A", createdAt: "2026-11-02" },
			},
			content_reports: {
				r1: {
					userId: "A",
					targetType: "COMMENT",
					targetId: "c1",
					targetUserId: "B",
					reason: "SPAM",
					details: "mine",
					excerpt: "their words",
					status: "PENDING",
					createdAt: "2026-11-03",
				},
				r2: { userId: "B", targetUserId: "A", excerpt: "about A" },
			},
		});
		const sources = await gatherExport(
			{ db: f.db as unknown as TablesDB, databaseId: "db" },
			"A",
			{ id: "A" },
		);
		const doc = buildExportDocument(sources, "https://nfe.example", "now");
		expect(doc.blocks).toEqual([
			{ id: "b1", blockedId: "B", createdAt: "2026-11-01" },
		]);
		expect(doc.reports).toEqual([
			{
				id: "r1",
				targetType: "COMMENT",
				targetId: "c1",
				reason: "SPAM",
				details: "mine",
				status: "PENDING",
				createdAt: "2026-11-03",
			},
		]);
		expect(JSON.stringify(doc)).not.toContain("their words");
		expect(JSON.stringify(doc)).not.toContain("about A");
		f.drop("blocks");
		f.drop("content_reports");
		const bare = await gatherExport(
			{ db: f.db as unknown as TablesDB, databaseId: "db" },
			"A",
			{ id: "A" },
		);
		expect([bare.blocks, bare.reports]).toEqual([[], []]);
	});
});
