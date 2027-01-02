type DeletionStep = { done: boolean };
type NotificationBatch = {
	examined: number;
	delivered: number;
	failed: number;
	pushed?: number;
};

type MediaPurgeBatch = { examined: number; purged: number; failed: number };
type ExportBatch = {
	examined: number;
	ready: number;
	failed: number;
	purged: number;
};
type OutboxCounts = { pending: number; failed: number };
type ReclaimBatch = {
	scanned: number;
	reclaimed: number;
	skipped: number;
	failed: number;
};

type AlertBatch = { checked: number; alerted: number; failed: number };

type BackgroundConsumers = {
	deletions: () => Promise<DeletionStep[]>;
	notifications: () => Promise<NotificationBatch>;
	media?: () => Promise<MediaPurgeBatch>;
	exports?: () => Promise<ExportBatch>;
	outbox?: () => Promise<OutboxCounts | undefined>;
	alerts?: () => Promise<AlertBatch | undefined>;
	reclaim?: () => Promise<ReclaimBatch | undefined>;
	budgetMs?: number;
	now?: () => number;
};

const errorName = (error: unknown) =>
	error instanceof Error ? error.name : typeof error;

// Reported only on the ticks where the reclaim was due.
async function reclaimCounts(
	reclaim: BackgroundConsumers["reclaim"],
): Promise<{ reclaim?: Partial<ReclaimBatch> & { error?: string } }> {
	try {
		const batch = await reclaim?.();
		if (!batch) return {};
		const { scanned, reclaimed, skipped, failed } = batch;
		return { reclaim: { scanned, reclaimed, skipped, failed } };
	} catch (error) {
		return { reclaim: { error: errorName(error) } };
	}
}

// Reported only when a search was due: most ticks have none.
async function alertCounts(
	alerts: BackgroundConsumers["alerts"],
): Promise<{ alerts?: Partial<AlertBatch> & { error?: string } }> {
	try {
		const batch = await alerts?.();
		return batch && (batch.checked || batch.failed) ? { alerts: batch } : {};
	} catch (error) {
		return { alerts: { error: errorName(error) } };
	}
}

export async function runBackgroundConsumers({
	deletions,
	notifications,
	media,
	exports,
	outbox,
	alerts,
	reclaim,
	budgetMs = 8000,
	now = Date.now,
}: BackgroundConsumers) {
	const until = now() + budgetMs;
	const deletion: { steps: number; done: number; error?: string } = {
		steps: 0,
		done: 0,
	};
	try {
		while (now() < until) {
			const progress = await deletions();
			if (progress.length === 0) break;
			deletion.steps += progress.length;
			deletion.done += progress.filter((step) => step.done).length;
		}
	} catch (error) {
		deletion.error = errorName(error);
	}
	let notification: NotificationBatch & { error?: string } = {
		examined: 0,
		delivered: 0,
		failed: 0,
	};
	try {
		const batch = await notifications();
		const { examined, delivered, failed, pushed } = batch;
		notification = { examined, delivered, failed, pushed };
	} catch (error) {
		notification.error = errorName(error);
	}
	let purge: (MediaPurgeBatch & { error?: string }) | undefined;
	if (media) {
		purge = { examined: 0, purged: 0, failed: 0 };
		try {
			const batch = await media();
			purge = {
				examined: batch.examined,
				purged: batch.purged,
				failed: batch.failed,
			};
		} catch (error) {
			purge.error = errorName(error);
		}
	}
	let exported: (ExportBatch & { error?: string }) | undefined;
	if (exports) {
		exported = { examined: 0, ready: 0, failed: 0, purged: 0 };
		try {
			const batch = await exports();
			exported = {
				examined: batch.examined,
				ready: batch.ready,
				failed: batch.failed,
				purged: batch.purged,
			};
		} catch (error) {
			exported.error = errorName(error);
		}
	}
	let counts: (Partial<OutboxCounts> & { error?: string }) | undefined;
	try {
		counts = await outbox?.();
	} catch (error) {
		counts = { error: errorName(error) };
	}
	const alerted = await alertCounts(alerts);
	// Last: a reclaim run is the slowest step and must not delay the others.
	const reclaimed = await reclaimCounts(reclaim);
	return {
		deletions: deletion,
		notifications: notification,
		...(purge && { media: purge }),
		...(exported && { exports: exported }),
		...(counts && { outbox: counts }),
		...alerted,
		...reclaimed,
	};
}

// Gauges cost two count queries: refresh them at most once per interval. `sooner` lets a
// result ask for its next read before the interval; a failed read waits the whole interval.
export function throttledCounts<T>(
	read: () => Promise<T>,
	intervalMs = 30_000,
	now: () => number = Date.now,
	sooner?: (value: T) => number | undefined,
) {
	let next = Number.NEGATIVE_INFINITY;
	return async () => {
		if (now() < next) return undefined;
		next = now() + intervalMs;
		const value = await read();
		const delay = sooner?.(value);
		if (delay !== undefined) next = now() + delay;
		return value;
	};
}

export function internalConsumerAuthorized(
	provided: string | null,
	expected: string | undefined,
) {
	if (!expected || expected.length < 32 || !provided) return false;
	const a = new TextEncoder().encode(provided);
	const b = new TextEncoder().encode(expected);
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
	return diff === 0;
}
