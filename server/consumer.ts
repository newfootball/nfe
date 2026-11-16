type Emit = (event: string, fields: Record<string, unknown>) => void;
type Counts = {
	deletions?: { steps?: number; error?: string };
	notifications?: { examined?: number; error?: string };
	exports?: { examined?: number; purged?: number; error?: string };
};

export function startConsumer(options: {
	run: () => Promise<Response> | Response;
	intervalMs: number;
	emit: Emit;
}) {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let current: Promise<void> | undefined;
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
				counts.deletions?.steps ||
				counts.deletions?.error ||
				counts.notifications?.examined ||
				counts.notifications?.error ||
				counts.exports?.examined ||
				counts.exports?.purged ||
				counts.exports?.error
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
		async stop(timeoutMs = 9000) {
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
