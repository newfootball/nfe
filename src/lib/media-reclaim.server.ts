import "@tanstack/react-start/server-only";
import { type Models, Query, type TablesDB } from "node-appwrite";
import { fenceAccounts } from "./account-lifecycle-anchor.server";
import { AuthFailure } from "./auth-context.server";
import { mediaPath } from "./media-contract";
import {
	assetTable,
	databaseId,
	type MediaIO,
	mediaDB,
	patch,
	row,
	transactionWith,
} from "./media-db.server";
import {
	ABANDONED_AFTER_MS,
	discardPatch,
	reclaimVerdict,
} from "./media-policy";
import { purgeQuietly } from "./media-purge.server";

// The reclaim rules, shared by the background consumer and scripts/media-recover.ts.
export async function reclaimable(
	a: Models.DefaultRow,
	db: TablesDB,
	transactionId?: string,
	now = Date.now(),
) {
	const verdict = reclaimVerdict(
		{
			state: a.state,
			kind: a.kind,
			postId: a.postId,
			leaseUntil: a.leaseUntil,
			updatedAt: a.updatedAt,
		},
		now,
	);
	if (verdict !== "superseded-avatar-only") return verdict === "free";
	const profile = await row(db, "profiles", a.ownerId, transactionId);
	return profile.image !== mediaPath(a.$id);
}

type Pass = "unattached" | "avatars";
export type ReclaimIO = MediaIO & {
	now: () => number;
	candidates: (
		pass: Pass,
		limit: number,
		after?: string,
	) => Promise<Models.DefaultRow[]>;
	purge: (id: string) => Promise<boolean>;
};

class Ineligible extends Error {}
// Discards the row in the transaction that re-checks it. That transaction is fenced on
// the owner like every request that publishes an asset or makes it the profile image, so
// one of the two replays and sees what the other committed. Returns null when the asset
// is no longer eligible, or while its owner's account is suspended or being deleted.
export async function discardAbandonedWith(
	io: Pick<ReclaimIO, "db" | "fence" | "pause" | "now">,
	id: string,
	ownerId: string,
) {
	try {
		return await transactionWith(io, async (db, tx) => {
			try {
				await io.fence(tx, [ownerId]);
			} catch (e) {
				if (e instanceof AuthFailure && e.reason === "forbidden")
					throw new Ineligible();
				throw e;
			}
			const a = await row(db, assetTable, id, tx);
			if (a.ownerId !== ownerId || !(await reclaimable(a, db, tx, io.now())))
				throw new Ineligible();
			await patch(
				db,
				id,
				discardPatch({ uploadId: a.uploadId, versionId: a.versionId }),
				tx,
			);
			return a;
		});
	} catch (e) {
		if (e instanceof Ineligible) return null;
		throw e;
	}
}

// Every unattached state; CANCELLED rows are already discarded and never scanned.
const unattached = [
	"ALLOCATED",
	"INITIALIZING",
	"UPLOADING",
	"FINALIZING",
	"READY",
	"REJECTED",
];
// Both sets are walked by id, a page per run. A row that cannot be reclaimed stays in
// its set (a current avatar, the upload of a suspended account): the walk moves past it
// instead of meeting it again at the head of every page.
export function reclaimQueries(
	pass: Pass,
	limit: number,
	now: number,
	after?: string,
) {
	return [
		...(pass === "unattached"
			? [Query.equal("state", unattached), Query.isNull("postId")]
			: [Query.equal("state", "ATTACHED"), Query.equal("kind", "avatar")]),
		Query.lessThan(
			"updatedAt",
			new Date(now - ABANDONED_AFTER_MS).toISOString(),
		),
		...(after ? [Query.greaterThan("$id", after)] : []),
		Query.orderAsc("$id"),
		Query.limit(limit),
	];
}

const liveIO = (): ReclaimIO => {
	const db = mediaDB(true);
	return {
		db,
		fence: fenceAccounts,
		pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
		now: Date.now,
		purge: purgeQuietly,
		candidates: async (pass, limit, after) =>
			(
				await db.listRows({
					databaseId: databaseId(),
					tableId: assetTable,
					queries: reclaimQueries(pass, limit, Date.now(), after),
					total: false,
				})
			).rows,
	};
};
export function discardAbandoned(id: string, ownerId: string) {
	return discardAbandonedWith(liveIO(), id, ownerId);
}

async function reclaim(io: ReclaimIO, candidate: Models.DefaultRow) {
	try {
		if (!(await reclaimable(candidate, io.db, undefined, io.now())))
			return "skipped";
		const discarded = await discardAbandonedWith(
			io,
			candidate.$id,
			String(candidate.ownerId),
		);
		if (!discarded) return "skipped";
		// A failed purge leaves a discarded row that the purge consumer retries.
		return (await io.purge(candidate.$id)) ? "reclaimed" : "failed";
	} catch {
		return "failed";
	}
}

// One bounded run: at most `limit` unattached assets and `avatarLimit` attached avatars
// are examined, and no asset is started once `budgetMs` has elapsed. `more` asks the
// caller for the next run before its interval.
export function mediaReclaimer(
	io: () => ReclaimIO = liveIO,
	{ limit = 10, avatarLimit = 50, budgetMs = 4_000 } = {},
) {
	const cursors: Partial<Record<Pass, string>> = {};
	return async () => {
		const live = io(),
			until = live.now() + budgetMs,
			counts = { scanned: 0, reclaimed: 0, skipped: 0, failed: 0 };
		// Examines one page of a set; true while its walk has not reached the end.
		const walk = async (pass: Pass, size: number) => {
			if (live.now() >= until) return false;
			const page = await live.candidates(pass, size, cursors[pass]);
			let walked = 0;
			for (const a of page) {
				if (live.now() >= until) break;
				counts.scanned++;
				counts[await reclaim(live, a)]++;
				cursors[pass] = a.$id;
				walked++;
			}
			// The last page was walked to its end: the next run starts over. Until then the
			// walk only moves forward, so it may continue before the interval.
			if (walked < page.length || page.length >= size) return walked > 0;
			delete cursors[pass];
			return false;
		};
		const unattachedLeft = await walk("unattached", limit);
		const avatarsLeft = await walk("avatars", avatarLimit);
		return { ...counts, more: unattachedLeft || avatarsLeft };
	};
}
