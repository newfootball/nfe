import { beforeAll, expect, mock, test } from "bun:test";
import { AppwriteException, type TablesDB } from "node-appwrite";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { fenceAccountsWith } = await import(
	"../src/lib/account-lifecycle-anchor.server"
);
const { AuthFailure } = await import("../src/lib/auth-context.server");
const {
	activeAssetQueries,
	claimWith,
	fencedPatchWith,
	leasedWith,
	transactionWith,
} = await import("../src/lib/media-db.server");
const { MediaRetryError } = await import("../src/lib/media-policy");
type MediaIO = import("../src/lib/media-db.server").MediaIO;

beforeAll(() => {
	process.env.START_APPWRITE_DATABASE ??= "db";
});

const anchors = "account_lifecycle_anchors";
const assets = "media_assets";
const owner = "alice";

// Optimistic-transaction fake of the Appwrite boundary: a staged write whose row
// changed since it was staged is refused at commit with the backend's conflict type.
class Store {
	rows = new Map<string, { value: Record<string, unknown>; version: number }>();
	txs = new Map<
		string,
		Map<string, { value: Record<string, unknown>; base: number }>
	>();
	next = 0;
	conflicts = 0;
	key(table: string, id: string) {
		return `${table}/${id}`;
	}
	seed(table: string, id: string, value: Record<string, unknown>) {
		const version = (this.rows.get(this.key(table, id))?.version ?? 0) + 1;
		this.rows.set(this.key(table, id), { value, version });
	}
	value(table: string, id: string) {
		return this.rows.get(this.key(table, id))?.value;
	}
	async getRow({
		tableId,
		rowId,
		transactionId,
	}: {
		tableId: string;
		rowId: string;
		transactionId?: string;
	}) {
		const key = this.key(tableId, rowId),
			staged = transactionId && this.txs.get(transactionId)?.get(key),
			row = this.rows.get(key);
		if (staged) return { ...staged.value, $id: rowId };
		if (!row) throw new AppwriteException("missing", 404, "row_not_found");
		return { ...row.value, $id: rowId, $updatedAt: String(row.version) };
	}
	async createTransaction() {
		const id = `tx${++this.next}`;
		this.txs.set(id, new Map());
		return { $id: id };
	}
	async updateRow({
		tableId,
		rowId,
		transactionId,
		data,
	}: {
		tableId: string;
		rowId: string;
		transactionId: string;
		data: Record<string, unknown>;
	}) {
		const key = this.key(tableId, rowId),
			writes = this.txs.get(transactionId),
			row = this.rows.get(key),
			staged = writes?.get(key);
		const value = { ...(staged?.value ?? row?.value), ...data };
		writes?.set(key, { value, base: staged?.base ?? row?.version ?? 0 });
		return { ...value, $id: rowId };
	}
	async updateTransaction({
		transactionId,
		commit,
	}: {
		transactionId: string;
		commit?: boolean;
		rollback?: boolean;
	}) {
		const writes = this.txs.get(transactionId);
		if (!writes) throw new Error("unknown transaction");
		this.txs.delete(transactionId);
		if (!commit) return;
		for (const [key, row] of writes)
			if ((this.rows.get(key)?.version ?? 0) !== row.base) {
				this.conflicts++;
				throw new AppwriteException("conflict", 409, "transaction_conflict");
			}
		for (const [key, row] of writes)
			this.rows.set(key, { value: row.value, version: row.base + 1 });
	}
	db() {
		return this as unknown as TablesDB;
	}
}

function scene() {
	const store = new Store();
	store.seed(anchors, owner, { state: "ACTIVE" });
	for (const id of ["video", "thumbnail"])
		store.seed(assets, id, {
			ownerId: owner,
			state: "ALLOCATED",
			leaseUntil: null,
			metadataJson: null,
		});
	const pauses: number[] = [];
	const io: MediaIO = {
		db: store.db(),
		fence: (tx, ids) => fenceAccountsWith(store.db(), "db", tx, ids),
		pause: async (ms) => {
			pauses.push(ms);
		},
	};
	return { store, io, pauses };
}
// Holds the first callers until all of them arrived, so their transactions overlap.
function rendezvous(parties: number) {
	const waiting: (() => void)[] = [];
	let open = false;
	return () =>
		open
			? Promise.resolve()
			: new Promise<void>((resolve) => {
					waiting.push(resolve);
					if (waiting.length < parties) return;
					open = true;
					for (const release of waiting) release();
				});
}
const allocated = ["ALLOCATED", "INITIALIZING"];
const failure = (run: () => Promise<unknown>) =>
	run().then(
		() => undefined,
		(e: unknown) => e,
	);

test("a video and its thumbnail initialized together both commit on the first try", async () => {
	const { store, io } = scene(),
		meet = rendezvous(2);
	const overlapping: MediaIO = {
		...io,
		fence: async (tx, ids) => {
			await io.fence(tx, ids);
			await meet();
		},
	};
	const claims = await Promise.all(
		["video", "thumbnail"].map(async (id) => ({
			id,
			...(await claimWith(overlapping, id, owner, "INITIALIZING", allocated)),
		})),
	);
	expect(store.conflicts).toBe(1);
	expect(store.value(assets, "video")?.state).toBe("INITIALIZING");
	expect(store.value(assets, "thumbnail")?.state).toBe("INITIALIZING");
	// Each transfer then records its upload under its own lease.
	for (const { id, token } of claims)
		await fencedPatchWith(io, id, owner, "INITIALIZING", token, {
			state: "UPLOADING",
			uploadId: `upload-${id}`,
			leaseUntil: null,
		});
	expect(store.value(assets, "video")?.uploadId).toBe("upload-video");
	expect(store.value(assets, "thumbnail")?.uploadId).toBe("upload-thumbnail");
});

test("anchor contention raised while fencing is retried", async () => {
	const { store, io, pauses } = scene();
	let fences = 0;
	const contended: MediaIO = {
		...io,
		fence: async (tx, ids) => {
			if (++fences === 1)
				throw new AppwriteException(
					"Account anchor contention",
					409,
					"account_anchor_conflict",
				);
			await io.fence(tx, ids);
		},
	};
	await claimWith(contended, "video", owner, "INITIALIZING", allocated);
	expect(fences).toBe(2);
	expect(pauses).toHaveLength(1);
	expect(store.value(assets, "video")?.state).toBe("INITIALIZING");
});

test("contention that never clears is retryable busy, never forbidden", async () => {
	const { store, io, pauses } = scene();
	let attempts = 0;
	const starved: MediaIO = {
		...io,
		fence: async (tx, ids) => {
			attempts++;
			await io.fence(tx, ids);
			// Another fenced writer of the same account always commits first.
			store.seed(anchors, owner, { state: "ACTIVE" });
		},
	};
	const error = await failure(() =>
		claimWith(starved, "video", owner, "INITIALIZING", allocated),
	);
	expect(error).toBeInstanceOf(MediaRetryError);
	expect((error as InstanceType<typeof MediaRetryError>).reason).toBe("busy");
	expect(attempts).toBe(5);
	expect(pauses).toHaveLength(4);
	expect(store.value(assets, "video")?.state).toBe("ALLOCATED");
});

test("only typed transaction contention is retried", async () => {
	const { io, pauses } = scene();
	let runs = 0;
	const duplicate = new AppwriteException("exists", 409, "row_already_exists");
	expect(
		await failure(() =>
			transactionWith(io, async () => {
				runs++;
				throw duplicate;
			}),
		),
	).toBe(duplicate);
	expect(runs).toBe(1);
	expect(pauses).toHaveLength(0);
});

test("an account under deletion stays forbidden and is not retried", async () => {
	const { store, io, pauses } = scene();
	store.seed(anchors, owner, { state: "PREPARING" });
	const error = await failure(() =>
		claimWith(io, "video", owner, "INITIALIZING", allocated),
	);
	expect(error).toBeInstanceOf(AuthFailure);
	expect((error as InstanceType<typeof AuthFailure>).reason).toBe("forbidden");
	expect(pauses).toHaveLength(0);
	expect(store.value(assets, "video")?.state).toBe("ALLOCATED");
});

test("an account withdrawn between two attempts is forbidden, not busy", async () => {
	const { store, io } = scene();
	let attempts = 0;
	const withdrawn: MediaIO = {
		...io,
		fence: async (tx, ids) => {
			await io.fence(tx, ids);
			// The deletion commits its anchor write before this transaction does.
			if (++attempts === 1) store.seed(anchors, owner, { state: "PREPARING" });
		},
	};
	const error = await failure(() =>
		claimWith(withdrawn, "video", owner, "INITIALIZING", allocated),
	);
	expect(error).toBeInstanceOf(AuthFailure);
	expect((error as InstanceType<typeof AuthFailure>).reason).toBe("forbidden");
	expect(attempts).toBe(1);
	expect(store.value(assets, "video")?.state).toBe("ALLOCATED");
});

test("a live lease is busy; a wrong state or a foreign owner stays forbidden", async () => {
	const { store, io } = scene();
	await claimWith(io, "video", owner, "INITIALIZING", allocated);
	const leasedOut = await failure(() =>
		claimWith(io, "video", owner, "INITIALIZING", allocated),
	);
	expect(leasedOut).toBeInstanceOf(MediaRetryError);
	expect((leasedOut as InstanceType<typeof MediaRetryError>).reason).toBe(
		"busy",
	);
	const wrongState = await failure(() =>
		claimWith(io, "video", owner, "FINALIZING", ["UPLOADING", "FINALIZING"]),
	);
	expect(wrongState).toBeInstanceOf(AuthFailure);
	store.seed(anchors, "mallory", { state: "ACTIVE" });
	const foreign = await failure(() =>
		claimWith(io, "video", "mallory", "INITIALIZING", allocated),
	);
	expect(foreign).toBeInstanceOf(AuthFailure);
	expect((foreign as InstanceType<typeof AuthFailure>).reason).toBe(
		"forbidden",
	);
});

test("a failed initialization frees its lease so retry recovers at once", async () => {
	const { store, io } = scene();
	const lost = new Error("upload record was not written");
	expect(
		await failure(() =>
			leasedWith(io, "video", owner, "INITIALIZING", allocated, async () => {
				throw lost;
			}),
		),
	).toBe(lost);
	expect(store.value(assets, "video")).toMatchObject({
		state: "INITIALIZING",
		leaseUntil: null,
	});
	const retried = await leasedWith(
		io,
		"video",
		owner,
		"INITIALIZING",
		allocated,
		({ token }) =>
			fencedPatchWith(io, "video", owner, "INITIALIZING", token, {
				state: "UPLOADING",
				uploadId: "upload-video",
				leaseUntil: null,
			}),
	);
	expect(retried.state).toBe("UPLOADING");
});

test("a stale worker cannot free the lease of the claim that replaced it", async () => {
	const { store, io } = scene();
	let replacement: string | undefined;
	await failure(() =>
		leasedWith(io, "video", owner, "INITIALIZING", allocated, async () => {
			// The lease expires and another worker takes the asset over.
			store.seed(assets, "video", {
				...store.value(assets, "video"),
				leaseUntil: "2020-01-01T00:00:00.000Z",
			});
			replacement = (
				await claimWith(io, "video", owner, "INITIALIZING", allocated)
			).token;
			throw new Error("stale worker failed late");
		}),
	);
	const current = store.value(assets, "video");
	expect(JSON.parse(String(current?.metadataJson)).operationToken).toBe(
		replacement,
	);
	expect(Date.parse(String(current?.leaseUntil))).toBeGreaterThan(Date.now());
});

test("assets untouched for a day no longer count toward the active limit", () => {
	const now = Date.parse("2026-12-04T12:00:00.000Z");
	const queries = activeAssetQueries(owner, now).map((q) => JSON.parse(q));
	expect(queries).toContainEqual({
		method: "greaterThan",
		attribute: "updatedAt",
		values: ["2026-12-03T12:00:00.000Z"],
	});
	expect(queries).toContainEqual({
		method: "equal",
		attribute: "ownerId",
		values: [owner],
	});
	expect(queries).toContainEqual({
		method: "equal",
		attribute: "state",
		values: ["ALLOCATED", "INITIALIZING", "UPLOADING", "FINALIZING", "READY"],
	});
});
