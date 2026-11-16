import { expect, test } from "bun:test";
import { consumerStopMs } from "../server/consumer";
import {
	installGracefulShutdown,
	shutdownDeadlineMs,
} from "../server/shutdown";

const dockerDefaultStopMs = 10_000;

test("the drain budget fits under Docker's default stop timeout", () => {
	expect(consumerStopMs).toBeLessThan(shutdownDeadlineMs);
	expect(shutdownDeadlineMs).toBeLessThanOrEqual(dockerDefaultStopMs - 2_000);
});

test("a completed drain stops gracefully and exits 0", async () => {
	const stops: boolean[] = [];
	const exits: number[] = [];
	const shutdown = installGracefulShutdown(
		{ stop: (force) => void stops.push(Boolean(force)) },
		{ signals: false, exit: (code) => exits.push(code), drain: async () => {} },
	);
	await shutdown.shutdown("SIGTERM");
	expect(shutdown.isDraining()).toBe(true);
	expect(stops).toEqual([false]);
	expect(exits).toEqual([0]);
});

test("a stuck drain is cut at the deadline: connections closed, process exits", async () => {
	const stops: boolean[] = [];
	const exits: number[] = [];
	const logs: string[] = [];
	const shutdown = installGracefulShutdown(
		{
			stop: (force) => {
				stops.push(Boolean(force));
				return force ? undefined : new Promise<void>(() => {});
			},
		},
		{
			signals: false,
			deadlineMs: 20,
			log: (event) => logs.push(event),
			exit: (code) => exits.push(code),
			drain: () => new Promise<void>(() => {}),
		},
	);
	const started = performance.now();
	await shutdown.shutdown("SIGTERM");
	expect(performance.now() - started).toBeLessThan(500);
	expect(stops).toEqual([false, true]);
	expect(exits).toEqual([0]);
	expect(logs).toContain("drain deadline");
	await shutdown.shutdown("SIGTERM");
	expect(exits).toEqual([0]);
});
