type Emit = (event: string, fields: Record<string, unknown>) => void;
type Counts = {
	deletions?: { steps?: number; error?: string };
	notifications?: { examined?: number; error?: string };
	exports?: { examined?: number; purged?: number; error?: string };
	outbox?: { pending?: number; failed?: number; error?: string };
	// Present only on the ticks where a saved search was due.
	alerts?: object;
	// Present only on the ticks where a media reclaim ran: every run is logged.
	reclaim?: object;
};

type OutboxGauge = { pending: number; failed: number };

// Shutdown budget: stop() must return before the drain deadline (server/shutdown.ts).
export const consumerStopMs = 6_000;

export function startConsumer(options: {
	run: () => Promise<Response> | Response;
	intervalMs: number;
	emit: Emit;
}) {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let current: Promise<void> | undefined;
	let outbox: OutboxGauge | undefined;
	async function tick() {
		const started = performance.now();
		try {
			const response = await options.run();
			const ms = Math.round(performance.now() - started);
			if (!response.ok) {
				await response.body?.cancel();
				options.emit("consumer_failed", { status: response.status, ms });
				return;
			}
			const counts = (await response.json()) as Counts;
			if (
				typeof counts.outbox?.pending === "number" &&
				typeof counts.outbox.failed === "number"
			)
				outbox = {
					pending: counts.outbox.pending,
					failed: counts.outbox.failed,
				};
			else if (counts.outbox?.error)
				options.emit("consumer_failed", { outbox: counts.outbox.error });
			if (
				counts.deletions?.steps ||
				counts.deletions?.error ||
				counts.notifications?.examined ||
				counts.notifications?.error ||
				counts.exports?.examined ||
				counts.exports?.purged ||
				counts.exports?.error ||
				counts.alerts ||
				counts.reclaim
			)
				options.emit("consumer", { ...counts, ms });
		} catch (error) {
			options.emit("consumer_failed", {
				error: error instanceof Error ? error.name : typeof error,
			});
		}
	}
	function schedule() {
		if (stopped) return;
		timer = setTimeout(() => {
			current = tick().finally(() => {
				current = undefined;
				schedule();
			});
		}, options.intervalMs);
		timer.unref?.();
	}
	schedule();
	return {
		outbox: () => outbox,
		async stop(timeoutMs = consumerStopMs) {
			stopped = true;
			clearTimeout(timer);
			if (!current) return;
			let deadline: ReturnType<typeof setTimeout> | undefined;
			await Promise.race([
				current,
				new Promise((resolve) => {
					deadline = setTimeout(resolve, timeoutMs);
				}),
			]);
			clearTimeout(deadline);
		},
	};
}

export function isInternalPath(pathname: string) {
	return /^\/+internal(\/|$)/i.test(pathname);
}
