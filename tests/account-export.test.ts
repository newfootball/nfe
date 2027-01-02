import { afterEach, expect, spyOn, test } from "bun:test";
import { AppwriteException, TablesDB } from "node-appwrite";
import {
	consumeAccountExports,
	eraseAccountExports,
	nextExportId,
	requestAccountExport,
} from "../src/lib/account-export.server";
import {
	canRequestExport,
	EXPORT_REQUEST_WINDOW_MS,
	exportDownloadPath,
	exportStatus,
} from "../src/lib/account-export-contract";
import { buildExportDocument } from "../src/lib/account-export-document";
import { accountExportResponse } from "../src/lib/account-export-routes.server";
import * as storage from "../src/lib/account-export-storage.server";
import { exportObjectKey } from "../src/lib/account-export-storage.server";
import { runBackgroundConsumers } from "../src/lib/background-consumer";

const saved = { ...process.env };
afterEach(() => {
	process.env = { ...saved };
});
function configure() {
	Object.assign(process.env, {
		START_APP_ORIGIN: "http://127.0.0.1:3588",
		START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
		START_APPWRITE_ENDPOINT: "http://127.0.0.1:18158/v1",
		START_APPWRITE_PROJECT: "synthetic",
		START_APPWRITE_SESSION_KEY: "session",
		START_APPWRITE_DATABASE: "db",
		START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: "account-key",
	});
}
const now = Date.parse("2026-11-16T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const id = "a".repeat(36);

test("status hides storage details and reports the 24 h request window", () => {
	expect(exportStatus(null, now)).toMatchObject({ state: "NONE", id: null });
	const ready = {
		$id: id,
		state: "READY",
		requestedAt: iso(now - 60_000),
		expiresAt: iso(now + 60_000),
		objectKey: "secret/key",
		versionId: "v1",
	};
	const status = exportStatus(ready, now);
	expect(status).toEqual({
		state: "READY",
		id,
		requestedAt: iso(now - 60_000),
		expiresAt: iso(now + 60_000),
		nextAllowedAt: iso(now - 60_000 + EXPORT_REQUEST_WINDOW_MS),
		limited: false,
	});
	expect(JSON.stringify(status)).not.toContain("secret");
	expect(exportStatus({ ...ready, expiresAt: iso(now) }, now).state).toBe(
		"EXPIRED",
	);
	expect(exportStatus({ ...ready, state: "BOGUS" }, now).state).toBe("FAILED");
	expect(canRequestExport(ready, now)).toBe(false);
	expect(
		canRequestExport(
			{ ...ready, requestedAt: iso(now - EXPORT_REQUEST_WINDOW_MS) },
			now,
		),
	).toBe(true);
	expect(canRequestExport(null, now)).toBe(true);
	expect(exportDownloadPath(id)).toBe(`/account-export/${id}`);
});

test("the document keeps an allowlist and gives absolute media links", () => {
	const doc = buildExportDocument(
		{
			account: { id: "alice", email: "alice@example.test" },
			profile: {
				$id: "alice",
				name: "Alice",
				nameFolded: "alice",
				image: "/media/img",
			},
			privateProfile: { $id: "alice", fullName: "Alice A", role: "admin" },
			posts: [
				{
					$id: "p2",
					title: "Second",
					titleFolded: "second",
					createdAt: "2026-02-01",
				},
				{ $id: "p1", title: "First", createdAt: "2026-01-01" },
			],
			media: [
				{
					$id: "m1",
					state: "ATTACHED",
					kind: "video",
					objectKey: "prefix/m1",
					sha256: "x",
					createdAt: "2026-01-01",
				},
				{ $id: "m2", state: "UPLOADING", kind: "video" },
			],
			comments: [{ $id: "c1", content: "Nice", postId: "p1" }],
			likes: [],
			favorites: [],
			following: [{ $id: "f1", followingId: "bob" }],
			followers: [{ $id: "f2", followerId: "carol" }],
			messages: [{ $id: "msg", fromUserId: "alice", toUserId: "bob" }],
			messageImages: [
				{
					$id: "msg",
					fromUserId: "alice",
					toUserId: "bob",
					assetId: "picture",
				},
			],
			shortlist: [
				{
					$id: "s2",
					scoutId: "alice",
					playerId: "dan",
					createdAt: "2026-02-01",
				},
				{
					$id: "s1",
					scoutId: "alice",
					playerId: "eve",
					createdAt: "2026-01-01",
				},
			],
			savedSearches: [
				{
					$id: "q1",
					scoutId: "alice",
					name: "Left backs",
					query: JSON.stringify({ position: "LEFT_BACK", radius: 50 }),
					createdAt: "2026-01-01",
				},
			],
			blocks: [],
			reports: [],
			truncated: ["likes"],
		},
		"https://nfe.example",
		iso(now),
	);
	expect(doc.profile?.image).toBe("https://nfe.example/media/img");
	expect(doc.posts.map((p) => p?.id)).toEqual(["p1", "p2"]);
	expect(doc.media).toEqual([
		{
			id: "m1",
			kind: "video",
			postId: null,
			mimetype: null,
			byteSize: null,
			createdAt: "2026-01-01",
			link: "https://nfe.example/media/m1",
		},
	]);
	expect(doc.follows.following[0]).toMatchObject({ followingId: "bob" });
	expect(doc.scouting.shortlist).toEqual([
		{ id: "s1", playerId: "eve", createdAt: "2026-01-01" },
		{ id: "s2", playerId: "dan", createdAt: "2026-02-01" },
	]);
	expect(doc.scouting.savedSearches).toEqual([
		{
			id: "q1",
			name: "Left backs",
			createdAt: "2026-01-01",
			query: { position: "LEFT_BACK", radius: 50 },
		},
	]);
	expect(doc.truncated).toEqual(["likes"]);
	const text = JSON.stringify(doc);
	for (const secret of ["Folded", "objectKey", "sha256", "prefix/", "role"])
		expect(text).not.toContain(secret);
});

test("export object keys stay under the media prefix and reject forged ids", () => {
	expect(exportObjectKey("nfe/", id)).toBe(`nfe/exports/${id}.json`);
	expect(() => exportObjectKey("nfe/", "../../victim")).toThrow();
});

test("a request inside the window is refused and a concurrent one collides", async () => {
	configure();
	let latest: Record<string, unknown> | null = null;
	const list = spyOn(TablesDB.prototype, "listRows").mockImplementation(
		async () => ({ rows: latest ? [latest] : [], total: 0 }) as never,
	);
	const create = spyOn(TablesDB.prototype, "createRow").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			return { $id: args.rowId, ...args.data } as never;
		},
	);
	try {
		const first = await requestAccountExport("alice", { id: "alice" }, now);
		expect(first).toMatchObject({ state: "QUEUED", limited: false });
		expect(first.id).toBe(nextExportId("alice", null));
		expect(create.mock.calls[0]?.[0]).toMatchObject({
			tableId: "account_data_exports",
			permissions: [],
			data: { ownerId: "alice", state: "QUEUED", attempts: 0 },
		});
		latest = { $id: first.id, state: "QUEUED", requestedAt: iso(now) };
		const again = await requestAccountExport("alice", {}, now + 60_000);
		expect(again).toMatchObject({ state: "QUEUED", limited: true });
		expect(create).toHaveBeenCalledTimes(1);

		latest = null;
		create.mockImplementation(async () => {
			latest = { $id: "winner", state: "QUEUED", requestedAt: iso(now) };
			throw new AppwriteException("exists", 409, "row_already_exists");
		});
		expect(await requestAccountExport("alice", {}, now)).toMatchObject({
			id: "winner",
			limited: true,
		});
	} finally {
		list.mockRestore();
		create.mockRestore();
	}
	expect(nextExportId("alice", "x")).not.toBe(nextExportId("bob", "x"));
	expect(nextExportId("alice", null)).toMatch(/^[a-f0-9]{36}$/);
});

test("the consumer claims a queued export, uploads it and marks it ready", async () => {
	configure();
	let row: Record<string, unknown> = {
		$id: id,
		ownerId: "alice",
		state: "QUEUED",
		attempts: 0,
		accountJson: JSON.stringify({ id: "alice" }),
		requestedAt: iso(Date.now() - 1000),
	};
	const txs = new Map<string, Record<string, unknown>>();
	let seq = 0;
	const begin = spyOn(
		TablesDB.prototype,
		"createTransaction",
	).mockImplementation(async () => {
		const tx = `tx${++seq}`;
		txs.set(tx, {});
		return { $id: tx } as never;
	});
	const end = spyOn(TablesDB.prototype, "updateTransaction").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			if (args.commit) row = { ...row, ...txs.get(args.transactionId) };
			return {} as never;
		},
	);
	const update = spyOn(TablesDB.prototype, "updateRow").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			Object.assign(txs.get(String(args.transactionId)) ?? {}, args.data);
			return { ...row, ...txs.get(String(args.transactionId)) } as never;
		},
	);
	const get = spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			if (args.tableId === "account_data_exports") return { ...row } as never;
			throw new AppwriteException("missing", 404, "row_not_found");
		},
	);
	const list = spyOn(TablesDB.prototype, "listRows").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			if (args.tableId === "account_data_exports") {
				const expired = args.queries?.some((q) => q.includes("lessThanEqual"));
				return { rows: expired ? [] : [{ ...row }], total: 0 } as never;
			}
			if (args.tableId === "comments")
				return {
					rows: [{ $id: "c1", userId: "alice", content: "Hi" }],
					total: 0,
				} as never;
			if (args.tableId === "scout_shortlists")
				return {
					rows: [{ $id: "s1", scoutId: "alice", playerId: "bob" }],
					total: 0,
				} as never;
			if (args.tableId === "scout_searches")
				throw new AppwriteException("missing", 404, "table_not_found");
			return { rows: [], total: 0 } as never;
		},
	);
	let uploaded = "";
	const put = spyOn(storage, "putExportObject").mockImplementation(
		async (_id, body) => {
			uploaded = body;
			return { objectKey: `nfe/exports/${id}.json`, versionId: "v1" };
		},
	);
	const remove = spyOn(storage, "deleteExportObjects").mockResolvedValue();
	try {
		expect(await consumeAccountExports()).toEqual({
			examined: 1,
			ready: 1,
			failed: 0,
			purged: 0,
		});
		expect(row).toMatchObject({
			state: "READY",
			versionId: "v1",
			token: null,
			leaseUntil: null,
			attempts: 1,
		});
		expect(Date.parse(String(row.expiresAt))).toBeGreaterThan(Date.now());
		const doc = JSON.parse(uploaded);
		expect(doc.account).toEqual({ id: "alice" });
		expect(doc.comments).toEqual([
			{
				id: "c1",
				postId: null,
				content: "Hi",
				createdAt: null,
				updatedAt: null,
			},
		]);
		expect(doc.scouting).toEqual({
			shortlist: [{ id: "s1", playerId: "bob", createdAt: null }],
			savedSearches: [],
		});
		expect(remove).not.toHaveBeenCalled();
	} finally {
		for (const spy of [begin, end, update, get, list, put, remove])
			spy.mockRestore();
	}
});

test("the consumer skips exports where the schema was never applied", async () => {
	configure();
	const list = spyOn(TablesDB.prototype, "listRows").mockRejectedValue(
		new AppwriteException("missing", 404, "table_not_found"),
	);
	try {
		expect(await consumeAccountExports()).toEqual({
			examined: 0,
			ready: 0,
			failed: 0,
			purged: 0,
		});
	} finally {
		list.mockRestore();
	}
});

test("account deletion waits for a running export, then erases its files", async () => {
	const remove = spyOn(storage, "deleteExportObjects").mockResolvedValue();
	try {
		const running = {
			$id: id,
			state: "RUNNING",
			leaseUntil: iso(now + 60_000),
		} as never;
		expect(await eraseAccountExports([running], now)).toBe(false);
		expect(remove).not.toHaveBeenCalled();
		expect(await eraseAccountExports([running], now + 120_000)).toBe(true);
		expect(remove).toHaveBeenCalledWith(id);
	} finally {
		remove.mockRestore();
	}
});

test("the download route answers 404 without a capability for forged ids", async () => {
	const response = await accountExportResponse("../../victim");
	expect(response.status).toBe(404);
	expect(response.headers.get("Location")).toBeNull();
	expect(response.headers.get("Cache-Control")).toBe("private, no-store");
});

test("export failures are reported by name only and do not stop other consumers", async () => {
	const result = await runBackgroundConsumers({
		deletions: async () => [],
		notifications: async () => ({ examined: 0, delivered: 0, failed: 0 }),
		exports: async () => {
			throw new TypeError("token=secret");
		},
	});
	expect(result.exports).toEqual({
		examined: 0,
		ready: 0,
		failed: 0,
		purged: 0,
		error: "TypeError",
	});
	expect(JSON.stringify(result)).not.toContain("secret");
});
