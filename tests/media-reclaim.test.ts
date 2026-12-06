import { beforeAll, expect, mock, test } from "bun:test";
import { Store } from "./transaction-store";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { fenceAccountsWith } = await import(
	"../src/lib/account-lifecycle-anchor.server"
);
const { discardPatch, reclaimVerdict } = await import(
	"../src/lib/media-policy"
);
const { discardAbandonedWith, mediaReclaimer, reclaimQueries } = await import(
	"../src/lib/media-reclaim.server"
);
type ReclaimIO = import("../src/lib/media-reclaim.server").ReclaimIO;

beforeAll(() => {
	process.env.START_APPWRITE_DATABASE ??= "db";
});

const anchors = "account_lifecycle_anchors";
const assets = "media_assets";
const owner = "alice";
const now = Date.parse("2026-12-06T12:00:00.000Z");
const hoursAgo = (hours: number) =>
	new Date(now - hours * 3600_000).toISOString();
const id = (n: number) =>
	`11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const unattachedStates = [
	"ALLOCATED",
	"INITIALIZING",
	"UPLOADING",
	"FINALIZING",
	"READY",
	"REJECTED",
];

function asset(fields: Record<string, unknown> = {}) {
	return {
		ownerId: owner,
		kind: "video",
		state: "UPLOADING",
		postId: null,
		leaseUntil: null,
		metadataJson: null,
		uploadId: "upload",
		versionId: null,
		updatedAt: hoursAgo(25),
		...fields,
	};
}

// The store stands for Appwrite and the fence is the real one. The candidate lookup
// applies the state filter of the real queries but neither their age cutoff nor their
// post filter, so the reclaimer's own check is what is tested.
function scene(rows: Record<string, Record<string, unknown>>) {
	const store = new Store();
	store.seed("profiles", owner, { image: null });
	store.seed(anchors, owner, { state: "ACTIVE" });
	for (const [rowId, value] of Object.entries(rows)) {
		store.seed(assets, rowId, value);
		store.seed(anchors, String(value.ownerId), { state: "ACTIVE" });
	}
	const purged: string[] = [];
	const lookups: [string, number, string | undefined][] = [];
	let clock = now;
	const stored = () =>
		[...store.rows]
			.filter(([key]) => key.startsWith(`${assets}/`))
			.map(([key, row]) => ({
				...row.value,
				$id: key.slice(assets.length + 1),
			})) as unknown as Awaited<ReturnType<ReclaimIO["candidates"]>>;
	const io: ReclaimIO = {
		db: store.db(),
		fence: (tx, ids) => fenceAccountsWith(store.db(), "db", tx, ids),
		pause: async () => {},
		now: () => clock,
		purge: async (assetId) => {
			purged.push(assetId);
			return true;
		},
		candidates: async (pass, limit, after) => {
			lookups.push([pass, limit, after]);
			return stored()
				.filter((a) =>
					pass === "unattached"
						? unattachedStates.includes(a.state)
						: a.state === "ATTACHED" && a.kind === "avatar",
				)
				.filter((a) => !after || a.$id > after)
				.sort((a, b) => a.$id.localeCompare(b.$id))
				.slice(0, limit);
		},
	};
	return {
		store,
		io,
		purged,
		lookups,
		advance: (ms: number) => {
			clock += ms;
		},
	};
}
const state = (store: Store, rowId: string) =>
	store.value(assets, rowId)?.state;
// Runs `concurrent` once, right after the discard transaction read `tableId`: the
// moment a request of the owner would have to commit to slip under the re-check.
function afterTransactionRead(
	store: Store,
	tableId: string,
	concurrent: () => Promise<void>,
) {
	const get = store.getRow.bind(store);
	let done = false;
	store.getRow = async (input) => {
		const value = await get(input);
		if (!done && input.transactionId && input.tableId === tableId) {
			done = true;
			await concurrent();
		}
		return value;
	};
}
// A fenced request of the owner, as the publish and avatar server functions commit it.
async function ownerCommits(
	store: Store,
	io: ReclaimIO,
	writes: [table: string, rowId: string, data: Record<string, unknown>][],
) {
	const tx = (await store.createTransaction()).$id;
	await io.fence(tx, [owner]);
	for (const [tableId, rowId, data] of writes)
		await store.updateRow({ tableId, rowId, transactionId: tx, data });
	await store.updateTransaction({ transactionId: tx, commit: true });
}

test("an asset is reclaimable only once unleased, a day old and unattached", () => {
	const abandoned = {
		state: "UPLOADING",
		kind: "video",
		postId: null,
		leaseUntil: null,
		updatedAt: hoursAgo(25),
	};
	expect(reclaimVerdict(abandoned, now)).toBe("free");
	expect(reclaimVerdict({ ...abandoned, leaseUntil: hoursAgo(1) }, now)).toBe(
		"free",
	);
	expect(
		reclaimVerdict({ ...abandoned, leaseUntil: hoursAgo(-0.1) }, now),
	).toBe("held");
	expect(reclaimVerdict({ ...abandoned, updatedAt: hoursAgo(23) }, now)).toBe(
		"held",
	);
	for (const kind of ["video", "thumbnail"])
		expect(reclaimVerdict({ ...abandoned, state: "ATTACHED", kind }, now)).toBe(
			"held",
		);
	expect(
		reclaimVerdict({ ...abandoned, state: "ATTACHED", kind: "avatar" }, now),
	).toBe("superseded-avatar-only");
	// Media a post names is held in every state; an avatar never carries a post.
	for (const state of ["REJECTED", "READY", "CANCELLED"])
		expect(
			reclaimVerdict(
				{ ...abandoned, state, kind: "original-video", postId: "post" },
				now,
			),
		).toBe("held");
	expect(
		reclaimVerdict({ ...abandoned, kind: "avatar", postId: "post" }, now),
	).toBe("free");
	// A cancelled row is finished whatever its age, which keeps a rerun eligible.
	expect(
		reclaimVerdict(
			{ ...abandoned, state: "CANCELLED", updatedAt: hoursAgo(0) },
			now,
		),
	).toBe("free");
});

test("a discarded row always stays visible to the purge retry", () => {
	expect(discardPatch({ uploadId: "upload", versionId: null })).toEqual({
		state: "CANCELLED",
		leaseUntil: null,
		metadataJson: null,
	});
	expect(discardPatch({ uploadId: null, versionId: "version" })).toEqual({
		state: "CANCELLED",
		leaseUntil: null,
		metadataJson: null,
	});
	// Nothing recorded: the interrupted initialization may still hold an upload.
	expect(typeof discardPatch({ uploadId: null }).uploadId).toBe("string");
	expect(discardPatch({}).uploadId).toBeTruthy();
});

test("a run reclaims abandoned assets and leaves leased, recent, attached and current-avatar ones", async () => {
	const rows = {
		[id(1)]: asset({ leaseUntil: hoursAgo(-0.1) }),
		[id(2)]: asset({ state: "READY", updatedAt: hoursAgo(1) }),
		[id(3)]: asset({ state: "ATTACHED", versionId: "v3" }),
		[id(4)]: asset({ state: "ATTACHED", kind: "avatar", versionId: "v4" }),
		[id(5)]: asset({ state: "ATTACHED", kind: "avatar", versionId: "v5" }),
		[id(6)]: asset({ state: "INITIALIZING", uploadId: null }),
		[id(7)]: asset({
			state: "READY",
			versionId: "v7",
			updatedAt: hoursAgo(30),
		}),
	};
	const { store, io, purged } = scene(rows);
	store.seed("profiles", owner, { image: `/media/${id(4)}` });
	const batch = await mediaReclaimer(() => io)();
	expect(batch).toEqual({
		scanned: 6,
		reclaimed: 3,
		skipped: 3,
		failed: 0,
		more: false,
	});
	expect(purged).toEqual([id(6), id(7), id(5)]);
	for (const kept of [1, 2, 3, 4])
		expect(store.value(assets, id(kept))).toEqual(rows[id(kept)]);
	expect(store.value(assets, id(7))).toMatchObject({
		state: "CANCELLED",
		leaseUntil: null,
		metadataJson: null,
		uploadId: "upload",
		versionId: "v7",
	});
	// The stuck initialization recorded no upload; it is still queued for purge.
	expect(state(store, id(6))).toBe("CANCELLED");
	expect(store.value(assets, id(6))?.uploadId).toBeTruthy();
	expect(state(store, id(5))).toBe("CANCELLED");
});

test("attached post media is refused even when a lookup returns it", async () => {
	const { store, io, purged } = scene({
		[id(1)]: asset({ state: "ATTACHED", versionId: "v1" }),
	});
	expect(await discardAbandonedWith(io, id(1), owner)).toBeNull();
	expect(state(store, id(1))).toBe("ATTACHED");
	const batch = await mediaReclaimer(() => ({
		...io,
		candidates: async (pass) =>
			pass === "unattached"
				? [{ ...asset({ state: "ATTACHED" }), $id: id(1) } as never]
				: [],
	}))();
	expect(batch).toMatchObject({ scanned: 1, reclaimed: 0, skipped: 1 });
	expect(state(store, id(1))).toBe("ATTACHED");
	expect(purged).toEqual([]);
});

test("each run is bounded by its batch size and the walk drains the set", async () => {
	const rows: Record<string, Record<string, unknown>> = {};
	for (let n = 1; n <= 7; n++)
		rows[id(n)] = asset({ updatedAt: hoursAgo(24 + n) });
	const { io, purged, lookups } = scene(rows);
	const run = mediaReclaimer(() => io, { limit: 3 });
	expect(await run()).toMatchObject({ scanned: 3, reclaimed: 3, more: true });
	expect(purged).toEqual([id(1), id(2), id(3)]);
	expect(await run()).toMatchObject({ scanned: 3, reclaimed: 3, more: true });
	expect(await run()).toMatchObject({ scanned: 1, reclaimed: 1, more: false });
	expect(await run()).toEqual({
		scanned: 0,
		reclaimed: 0,
		skipped: 0,
		failed: 0,
		more: false,
	});
	expect(purged).toHaveLength(7);
	expect(lookups.filter(([pass]) => pass === "unattached")).toEqual([
		["unattached", 3, undefined],
		["unattached", 3, id(3)],
		["unattached", 3, id(6)],
		["unattached", 3, undefined],
	]);
});

test("a run stops starting assets once its time budget is spent", async () => {
	const rows: Record<string, Record<string, unknown>> = {};
	for (let n = 1; n <= 5; n++)
		rows[id(n)] = asset({ updatedAt: hoursAgo(24 + n) });
	const { store, io, lookups, advance } = scene(rows);
	const slow: ReclaimIO = {
		...io,
		purge: async () => {
			advance(1500);
			return true;
		},
	};
	const batch = await mediaReclaimer(() => slow, { budgetMs: 4000 })();
	expect(batch).toMatchObject({ scanned: 3, reclaimed: 3, more: true });
	expect(state(store, id(4))).toBe("UPLOADING");
	expect(state(store, id(5))).toBe("UPLOADING");
	// The avatar pass is not even looked up once the budget is spent.
	expect(lookups.map(([pass]) => pass)).toEqual(["unattached"]);
});

test("attached avatars are walked a page per run, continuing early until the walk wraps", async () => {
	const rows: Record<string, Record<string, unknown>> = {};
	for (let n = 1; n <= 5; n++)
		rows[id(n)] = asset({
			ownerId: `owner-${n}`,
			state: "ATTACHED",
			kind: "avatar",
			versionId: `v${n}`,
		});
	const { store, io, purged, lookups } = scene(rows);
	// Only the third avatar was replaced; the others are current and stay forever.
	for (let n = 1; n <= 5; n++)
		store.seed("profiles", `owner-${n}`, {
			image: n === 3 ? `/media/${id(9)}` : `/media/${id(n)}`,
		});
	const run = mediaReclaimer(() => io, { avatarLimit: 2 });
	expect(await run()).toMatchObject({ scanned: 2, skipped: 2, more: true });
	expect(await run()).toMatchObject({
		scanned: 2,
		reclaimed: 1,
		skipped: 1,
		more: true,
	});
	// A short page ends the walk: nothing asks for an early run, the next one starts over.
	expect(await run()).toMatchObject({ scanned: 1, skipped: 1, more: false });
	expect(await run()).toMatchObject({ scanned: 2, skipped: 2, more: true });
	expect(purged).toEqual([id(3)]);
	expect(
		lookups.filter(([pass]) => pass === "avatars").map(([, , after]) => after),
	).toEqual([undefined, id(2), id(4), undefined]);
});

test("an asset touched after the lookup is skipped, not failed", async () => {
	const { store, io, purged } = scene({ [id(1)]: asset() });
	const stale = { ...asset(), $id: id(1) } as never;
	// The owner resumed the upload between the lookup and the transaction.
	store.seed(assets, id(1), asset({ updatedAt: hoursAgo(0) }));
	const batch = await mediaReclaimer(() => ({
		...io,
		candidates: async (pass) => (pass === "unattached" ? [stale] : []),
	}))();
	expect(batch).toMatchObject({
		scanned: 1,
		reclaimed: 0,
		skipped: 1,
		failed: 0,
	});
	expect(state(store, id(1))).toBe("UPLOADING");
	expect(purged).toEqual([]);
});

test("a write racing the discard transaction replays it against the new row", async () => {
	const { store, io, purged } = scene({ [id(1)]: asset() });
	const update = store.updateRow.bind(store);
	let raced = false;
	store.updateRow = async (input) => {
		const staged = await update(input);
		// The owner's request commits while the discard is staged but not committed.
		if (!raced && input.tableId === assets) {
			store.seed(assets, id(1), asset({ updatedAt: hoursAgo(0) }));
			raced = true;
		}
		return staged;
	};
	const batch = await mediaReclaimer(() => io)();
	expect(store.conflicts).toBe(1);
	expect(batch).toMatchObject({
		scanned: 1,
		reclaimed: 0,
		skipped: 1,
		failed: 0,
	});
	expect(state(store, id(1))).toBe("UPLOADING");
	expect(purged).toEqual([]);
});

test("a publish committing under the discard's re-check makes it replay and give up", async () => {
	const { store, io, purged } = scene({
		[id(1)]: asset({ state: "READY", uploadId: null, versionId: "v1" }),
	});
	afterTransactionRead(store, assets, () =>
		ownerCommits(store, io, [
			[assets, id(1), { state: "ATTACHED", postId: "post" }],
		]),
	);
	const batch = await mediaReclaimer(() => io)();
	expect(store.conflicts).toBe(1);
	expect(batch).toMatchObject({ scanned: 1, reclaimed: 0, skipped: 1 });
	expect(store.value(assets, id(1))).toMatchObject({
		state: "ATTACHED",
		postId: "post",
		versionId: "v1",
	});
	expect(purged).toEqual([]);
});

test("a publish that read the asset before the discard committed cannot attach it", async () => {
	const { store, io } = scene({
		[id(1)]: asset({ state: "READY", uploadId: null, versionId: "v1" }),
	});
	const tx = (await store.createTransaction()).$id;
	await io.fence(tx, [owner]);
	const seen = await store.getRow({
		tableId: assets,
		rowId: id(1),
		transactionId: tx,
	});
	expect(seen).toMatchObject({ state: "READY" });
	expect(await discardAbandonedWith(io, id(1), owner)).toMatchObject({
		versionId: "v1",
	});
	await store.updateRow({
		tableId: assets,
		rowId: id(1),
		transactionId: tx,
		data: { state: "ATTACHED", postId: "post" },
	});
	await expect(
		store.updateTransaction({ transactionId: tx, commit: true }),
	).rejects.toMatchObject({ code: 409, type: "transaction_conflict" });
	expect(state(store, id(1))).toBe("CANCELLED");
});

test("an avatar made current under the discard's re-check is kept", async () => {
	const { store, io, purged } = scene({
		[id(1)]: asset({ state: "ATTACHED", kind: "avatar", versionId: "v1" }),
	});
	store.seed("profiles", owner, { image: `/media/${id(9)}` });
	afterTransactionRead(store, "profiles", () =>
		ownerCommits(store, io, [
			["profiles", owner, { image: `/media/${id(1)}` }],
			[assets, id(1), { state: "ATTACHED" }],
		]),
	);
	const batch = await mediaReclaimer(() => io)();
	expect(store.conflicts).toBe(1);
	expect(batch).toMatchObject({ scanned: 1, reclaimed: 0, skipped: 1 });
	expect(state(store, id(1))).toBe("ATTACHED");
	expect(store.value("profiles", owner)?.image).toBe(`/media/${id(1)}`);
	expect(purged).toEqual([]);
});

test("media a post still names is never reclaimed, whatever its state", async () => {
	const original = asset({
		state: "REJECTED",
		kind: "original-video",
		postId: "post",
		uploadId: null,
		versionId: "v1",
		metadataJson: JSON.stringify({
			role: "original",
			source: "media",
			sourceId: id(2),
		}),
	});
	const { store, io, purged } = scene({ [id(1)]: original });
	expect(await discardAbandonedWith(io, id(1), owner)).toBeNull();
	const batch = await mediaReclaimer(() => io)();
	expect(batch).toMatchObject({ scanned: 1, reclaimed: 0, skipped: 1 });
	expect(store.value(assets, id(1))).toEqual(original);
	expect(purged).toEqual([]);
});

test("assets of an account that is not active are skipped without holding up the walk", async () => {
	const rows: Record<string, Record<string, unknown>> = {};
	for (let n = 1; n <= 3; n++) rows[id(n)] = asset({ ownerId: "leaving" });
	for (let n = 4; n <= 5; n++) rows[id(n)] = asset();
	const { store, io, purged } = scene(rows);
	store.seed(anchors, "leaving", { state: "PREPARING" });
	const run = mediaReclaimer(() => io, { limit: 3 });
	expect(await run()).toMatchObject({
		scanned: 3,
		reclaimed: 0,
		skipped: 3,
		failed: 0,
		more: true,
	});
	expect(await run()).toMatchObject({ scanned: 2, reclaimed: 2, more: false });
	for (let n = 1; n <= 3; n++)
		expect(store.value(assets, id(n))).toEqual(rows[id(n)]);
	expect(purged).toEqual([id(4), id(5)]);
});

test("the discard is refused for another owner than the one it fenced", async () => {
	const { store, io } = scene({ [id(1)]: asset() });
	store.seed(anchors, "mallory", { state: "ACTIVE" });
	expect(await discardAbandonedWith(io, id(1), "mallory")).toBeNull();
	expect(state(store, id(1))).toBe("UPLOADING");
});

test("a failed purge leaves a discarded row for the purge retry and a clean rerun", async () => {
	const { store, io } = scene({
		[id(1)]: asset({ state: "INITIALIZING", uploadId: null }),
		[id(2)]: asset({ updatedAt: hoursAgo(26) }),
	});
	const attempts: string[] = [];
	const flaky: ReclaimIO = {
		...io,
		purge: async (assetId) => {
			attempts.push(assetId);
			return false;
		},
	};
	const run = mediaReclaimer(() => flaky);
	expect(await run()).toEqual({
		scanned: 2,
		reclaimed: 0,
		skipped: 0,
		failed: 2,
		more: false,
	});
	// Both rows now match the purge consumer's queue: discarded, upload or version set.
	for (const n of [1, 2]) {
		const row = store.value(assets, id(n));
		expect(row?.state).toBe("CANCELLED");
		expect(row?.uploadId ?? row?.versionId).toBeTruthy();
	}
	expect(await run()).toMatchObject({ scanned: 0, failed: 0 });
	expect(attempts).toEqual([id(1), id(2)]);
});

test("a failed transaction leaves the asset for the next run, which finishes it", async () => {
	const { store, io, purged } = scene({
		[id(1)]: asset({ updatedAt: hoursAgo(26) }),
		[id(2)]: asset(),
	});
	const update = store.updateRow.bind(store);
	let outage = true;
	store.updateRow = async (input) => {
		if (outage && input.rowId === id(1)) throw new Error("upstream");
		return update(input);
	};
	const run = mediaReclaimer(() => io);
	expect(await run()).toMatchObject({ scanned: 2, reclaimed: 1, failed: 1 });
	expect(state(store, id(1))).toBe("UPLOADING");
	expect(purged).toEqual([id(2)]);
	outage = false;
	expect(await run()).toMatchObject({ scanned: 1, reclaimed: 1, failed: 0 });
	expect(state(store, id(1))).toBe("CANCELLED");
	expect(purged).toEqual([id(2), id(1)]);
});

test("lookups ask for a bounded, stale page walked by id", () => {
	const stale = {
		method: "lessThan",
		attribute: "updatedAt",
		values: ["2026-12-05T12:00:00.000Z"],
	};
	expect(
		reclaimQueries("unattached", 10, now, "cursor").map((q) => JSON.parse(q)),
	).toEqual([
		{ method: "equal", attribute: "state", values: unattachedStates },
		{ method: "isNull", attribute: "postId" },
		stale,
		{ method: "greaterThan", attribute: "$id", values: ["cursor"] },
		{ method: "orderAsc", attribute: "$id" },
		{ method: "limit", values: [10] },
	]);
	expect(
		reclaimQueries("avatars", 50, now, "cursor").map((q) => JSON.parse(q)),
	).toEqual([
		{ method: "equal", attribute: "state", values: ["ATTACHED"] },
		{ method: "equal", attribute: "kind", values: ["avatar"] },
		stale,
		{ method: "greaterThan", attribute: "$id", values: ["cursor"] },
		{ method: "orderAsc", attribute: "$id" },
		{ method: "limit", values: [50] },
	]);
	for (const pass of ["unattached", "avatars"] as const)
		expect(
			reclaimQueries(pass, 50, now).map((q) => JSON.parse(q).method),
		).not.toContain("greaterThan");
});
