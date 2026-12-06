import "@tanstack/react-start/server-only";
import { type Models, Query, type TablesDB } from "node-appwrite";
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
export type ReclaimIO = Pick<MediaIO, "db" | "pause"> & {
	now: () => number;
	candidates: (
		pass: Pass,
		limit: number,
		after?: string,
	) => Promise<Models.DefaultRow[]>;
	purge: (id: string) => Promise<boolean>;
};

class Ineligible extends Error {}
// Discards the row in the transaction that re-checks it; a concurrent writer of the
// row makes that transaction replay. Returns null when the asset is no longer eligible.
export async function discardAbandonedWith(
	io: Pick<ReclaimIO, "db" | "pause" | "now">,
	id: string,
) {
	try {
		return await transactionWith(io, async (db, tx) => {
			const a = await row(db, assetTable, id, tx);
			if (!(await reclaimable(a, db, tx, io.now()))) throw new Ineligible();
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
export function reclaimQueries(
	pass: Pass,
	limit: number,
	now: number,
	after?: string,
) {
	const stale = Query.lessThan(
		"updatedAt",
		new Date(now - ABANDONED_AFTER_MS).toISOString(),
	);
	// A reclaimed row leaves the first set, so its oldest page always moves on. A current
	// avatar stays attached for good: that set is walked by id, a page per run.
	return pass === "unattached"
		? [
				Query.equal("state", unattached),
				stale,
				Query.orderAsc("updatedAt"),
				Query.limit(limit),
			]
		: [
				Query.equal("state", "ATTACHED"),
				Query.equal("kind", "avatar"),
				stale,
				...(after ? [Query.greaterThan("$id", after)] : []),
				Query.orderAsc("$id"),
				Query.limit(limit),
			];
}

const liveIO = (): ReclaimIO => {
	const db = mediaDB(true);
	return {
		db,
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
export function discardAbandoned(id: string) {
	return discardAbandonedWith(liveIO(), id);
}

async function reclaim(io: ReclaimIO, candidate: Models.DefaultRow) {
	try {
		if (!(await reclaimable(candidate, io.db, undefined, io.now())))
			return "skipped";
		if (!(await discardAbandonedWith(io, candidate.$id))) return "skipped";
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
	let avatarCursor: string | undefined;
	return async () => {
		const live = io(),
			until = live.now() + budgetMs,
			counts = { scanned: 0, reclaimed: 0, skipped: 0, failed: 0 };
		// Returns how many rows of the page were examined before the budget ran out.
		const examine = async (
			page: Models.DefaultRow[],
			examined?: (a: Models.DefaultRow) => void,
		) => {
			let done = 0;
			for (const a of page) {
				if (live.now() >= until) break;
				counts.scanned++;
				counts[await reclaim(live, a)]++;
				examined?.(a);
				done++;
			}
			return done;
		};
		const abandoned = await live.candidates("unattached", limit);
		const done = await examine(abandoned);
		// Rows are left behind this page: the caller may run again before its interval.
		let more =
			counts.reclaimed > 0 &&
			(abandoned.length >= limit || done < abandoned.length);
		if (live.now() < until) {
			const avatars = await live.candidates(
				"avatars",
				avatarLimit,
				avatarCursor,
			);
			const walked = await examine(avatars, (a) => {
				avatarCursor = a.$id;
			});
			// The last page was walked to its end: the next run starts over. Until then the
			// walk only moves forward, so it may also continue before the interval.
			if (walked === avatars.length && avatars.length < avatarLimit)
				avatarCursor = undefined;
			else if (walked > 0) more = true;
		}
		return { ...counts, more };
	};
}
