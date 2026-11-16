// Graceful drain shared by the local runner (server.ts) and the production entry.
// In-flight requests finish first; at the deadline open connections are closed and
// the process exits, so a stuck drain never outlives the orchestrator stop timeout.
type Stoppable = {
	stop(closeActiveConnections?: boolean): Promise<void> | void;
};

// Docker's default stop timeout is 10 s; Coolify is configured with 30 s.
export const shutdownDeadlineMs = 8_000;

export function installGracefulShutdown(
	server: Stoppable,
	options: {
		deadlineMs?: number;
		log?: (event: string) => void;
		drain?: () => Promise<void>;
		exit?: (code: number) => void;
		signals?: boolean;
	} = {},
) {
	const deadlineMs = options.deadlineMs ?? shutdownDeadlineMs;
	const exit = options.exit ?? ((code: number) => process.exit(code));
	let draining = false;
	async function shutdown(signal: string) {
		if (draining) return;
		draining = true;
		options.log?.(`drain signal=${signal} deadlineMs=${deadlineMs}`);
		let deadline: ReturnType<typeof setTimeout> | undefined;
		const forced = new Promise<"deadline">((resolve) => {
			deadline = setTimeout(() => resolve("deadline"), deadlineMs);
		});
		const outcome = await Promise.race([
			Promise.all([server.stop(false), options.drain?.()]).then(
				() => "drained" as const,
				() => "failed" as const,
			),
			forced,
		]);
		clearTimeout(deadline);
		if (outcome !== "drained") {
			options.log?.(`drain ${outcome}`);
			await Promise.resolve(server.stop(true)).catch(() => {});
		}
		options.log?.("stopped");
		exit(0);
	}
	if (options.signals !== false) {
		process.once("SIGTERM", () => {
			void shutdown("SIGTERM");
		});
		process.once("SIGINT", () => {
			void shutdown("SIGINT");
		});
	}
	return { isDraining: () => draining, shutdown };
}
