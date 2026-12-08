import { beforeAll, expect, mock, test } from "bun:test";
import { AppwriteException } from "node-appwrite";
import { Store } from "./transaction-store";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { fenceAccountsWith } = await import(
	"../src/lib/account-lifecycle-anchor.server"
);
const { AuthFailure } = await import("../src/lib/auth-context.server");
const {
	activeAssetQueries,
	claimWith,
	discardOwnWith,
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

test("a cancel discards the owner's unattached asset and returns it as it was", async () => {
	const { store, io } = scene();
	store.seed(assets, "video", {
		...store.value(assets, "video"),
		state: "READY",
		versionId: "v1",
	});
	expect(await discardOwnWith(io, "video", owner)).toMatchObject({
		$id: "video",
		state: "READY",
		versionId: "v1",
	});
	expect(store.value(assets, "video")).toMatchObject({
		state: "CANCELLED",
		versionId: "v1",
	});
	store.seed(anchors, "mallory", { state: "ACTIVE" });
	const foreign = await failure(() =>
		discardOwnWith(io, "thumbnail", "mallory"),
	);
	expect(foreign).toBeInstanceOf(AuthFailure);
	expect(store.value(assets, "thumbnail")?.state).toBe("ALLOCATED");
});

test("a publish committing under the cancel's read makes it replay and refuse", async () => {
	const { store, io } = scene();
	store.seed(assets, "video", {
		...store.value(assets, "video"),
		state: "READY",
		postId: null,
		versionId: "v1",
	});
	const get = store.getRow.bind(store);
	let published = false;
	store.getRow = async (input) => {
		const value = await get(input);
		// The owner's fenced publish commits right after the cancel read the asset.
		if (!published && input.transactionId && input.tableId === assets) {
			published = true;
			const tx = (await store.createTransaction()).$id;
			await io.fence(tx, [owner]);
			await store.updateRow({
				tableId: assets,
				rowId: "video",
				transactionId: tx,
				data: { state: "ATTACHED", postId: "post" },
			});
			await store.updateTransaction({ transactionId: tx, commit: true });
		}
		return value;
	};
	const error = await failure(() => discardOwnWith(io, "video", owner));
	expect(error).toBeInstanceOf(AuthFailure);
	expect((error as InstanceType<typeof AuthFailure>).reason).toBe("forbidden");
	expect(store.conflicts).toBe(1);
	expect(store.value(assets, "video")).toMatchObject({
		state: "ATTACHED",
		postId: "post",
		versionId: "v1",
	});
});

test("a cancel refuses media a post names and leaves the row untouched", async () => {
	const { store, io } = scene();
	// An imported original stays REJECTED beside its delivery; the post lifecycle needs it so.
	const original = {
		ownerId: owner,
		kind: "original-video",
		state: "REJECTED",
		postId: "post",
		leaseUntil: null,
		metadataJson: JSON.stringify({
			role: "original",
			source: "media",
			sourceId: "video",
		}),
		versionId: "v1",
	};
	store.seed(assets, "original", original);
	const error = await failure(() => discardOwnWith(io, "original", owner));
	expect(error).toBeInstanceOf(AuthFailure);
	expect((error as InstanceType<typeof AuthFailure>).reason).toBe("forbidden");
	expect(store.value(assets, "original")).toEqual(original);
	// The same row without a post is an ordinary rejected upload and can be cancelled.
	store.seed(assets, "rejected", { ...original, kind: "video", postId: null });
	await discardOwnWith(io, "rejected", owner);
	expect(store.value(assets, "rejected")?.state).toBe("CANCELLED");
});

test("a cancel is refused while the owner's account is under deletion", async () => {
	const { store, io, pauses } = scene();
	store.seed(anchors, owner, { state: "PREPARING" });
	const error = await failure(() => discardOwnWith(io, "video", owner));
	expect(error).toBeInstanceOf(AuthFailure);
	expect((error as InstanceType<typeof AuthFailure>).reason).toBe("forbidden");
	expect(pauses).toHaveLength(0);
	expect(store.value(assets, "video")?.state).toBe("ALLOCATED");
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
