import { expect, test } from "bun:test";
import { isInternalPath, startConsumer } from "../server/consumer";
import {
	internalConsumerAuthorized,
	runBackgroundConsumers,
	throttledCounts,
} from "../src/lib/background-consumer";

const token = "t".repeat(43);

test("deletion steps repeat until no progress, then notifications run", async () => {
	const batches = [[{ done: false }, { done: false }], [{ done: true }], []];
	let calls = 0;
	const result = await runBackgroundConsumers({
		deletions: async () => batches[calls++] ?? [],
		notifications: async () => ({ examined: 2, delivered: 1, failed: 1 }),
	});
	expect(calls).toBe(3);
	expect(result).toEqual({
		deletions: { steps: 3, done: 1 },
		notifications: { examined: 2, delivered: 1, failed: 1 },
	});
});

test("the deletion loop stops at its time budget", async () => {
	let clock = 0;
	let calls = 0;
	const result = await runBackgroundConsumers({
		deletions: async () => {
			calls++;
			clock += 400;
			return [{ done: false }];
		},
		notifications: async () => ({ examined: 0, delivered: 0, failed: 0 }),
		budgetMs: 1000,
		now: () => clock,
	});
	expect(calls).toBe(3);
	expect(result.deletions.steps).toBe(3);
});

test("a deletion failure still runs notifications and keeps only the error name", async () => {
	class UpstreamFailure extends Error {
		override name = "UpstreamFailure";
	}
	const result = await runBackgroundConsumers({
		deletions: async () => {
			throw new UpstreamFailure("secret=abc body");
		},
		notifications: async () => {
			throw new TypeError("key=xyz");
		},
	});
	expect(result.deletions).toEqual({
		steps: 0,
		done: 0,
		error: "UpstreamFailure",
	});
	expect(result.notifications.error).toBe("TypeError");
	expect(JSON.stringify(result)).not.toContain("secret");
	expect(JSON.stringify(result)).not.toContain("key=");
});

test("saved-search alerts never fail the run and stay silent when idle", async () => {
	const base = {
		deletions: async () => [],
		notifications: async () => ({ examined: 0, delivered: 0, failed: 0 }),
	};
	const idle = { checked: 0, alerted: 0, failed: 0 };
	expect(
		await runBackgroundConsumers({ ...base, alerts: async () => idle }),
	).not.toHaveProperty("alerts");
	const batch = { checked: 2, alerted: 3, failed: 0 };
	expect(
		await runBackgroundConsumers({ ...base, alerts: async () => batch }),
	).toMatchObject({ alerts: batch });
	expect(
		await runBackgroundConsumers({
			...base,
			alerts: async () => {
				throw new TypeError("key=xyz");
			},
		}),
	).toMatchObject({ alerts: { error: "TypeError" } });
});

test("the internal trigger requires the exact boot token", () => {
	expect(internalConsumerAuthorized(token, token)).toBe(true);
	expect(internalConsumerAuthorized(null, token)).toBe(false);
	expect(internalConsumerAuthorized(`${token}x`, token)).toBe(false);
	expect(internalConsumerAuthorized("u".repeat(43), token)).toBe(false);
	expect(internalConsumerAuthorized("", "")).toBe(false);
	expect(internalConsumerAuthorized("short", "short")).toBe(false);
	expect(internalConsumerAuthorized(token, undefined)).toBe(false);
});

test("internal paths are never served publicly", () => {
	for (const path of [
		"/internal/consume",
		"/internal",
		"//internal/consume",
		"/INTERNAL/consume",
	])
		expect(isInternalPath(path)).toBe(true);
	for (const path of ["/internals", "/fr/internal", "/post/internal"])
		expect(isInternalPath(path)).toBe(false);
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("the worker never overlaps runs and logs only on work or failure", async () => {
	const events: [string, Record<string, unknown>][] = [];
	let active = 0;
	let peak = 0;
	let runs = 0;
	const replies = [
		{ deletions: { steps: 0, done: 0 }, notifications: { examined: 0 } },
		{ deletions: { steps: 4, done: 1 }, notifications: { examined: 0 } },
	];
	const consumer = startConsumer({
		intervalMs: 5,
		emit: (event, fields) => events.push([event, fields]),
		run: async () => {
			active++;
			peak = Math.max(peak, active);
			await wait(20);
			active--;
			const reply = replies[runs++];
			if (!reply) throw new Error("token=leak");
			return Response.json(reply);
		},
	});
	await wait(120);
	await consumer.stop();
	const settled = runs;
	await wait(40);
	expect(runs).toBe(settled);
	expect(peak).toBe(1);
	expect(events[0]?.[0]).toBe("consumer");
	expect(events[0]?.[1].deletions).toEqual({ steps: 4, done: 1 });
	expect(events[1]).toEqual(["consumer_failed", { error: "Error" }]);
	expect(JSON.stringify(events)).not.toContain("leak");
});

test("a refused trigger is logged with its status only", async () => {
	const events: [string, Record<string, unknown>][] = [];
	const consumer = startConsumer({
		intervalMs: 1,
		emit: (event, fields) => events.push([event, fields]),
		run: () => new Response("Not Found", { status: 404 }),
	});
	await wait(20);
	await consumer.stop();
	expect(events[0]?.[0]).toBe("consumer_failed");
	expect(events[0]?.[1].status).toBe(404);
});

test("stop waits for the in-flight run within its deadline", async () => {
	let finished = false;
	const consumer = startConsumer({
		intervalMs: 1,
		emit: () => {},
		run: async () => {
			await wait(30);
			finished = true;
			return Response.json({});
		},
	});
	await wait(10);
	await consumer.stop();
	expect(finished).toBe(true);
	let hung = false;
	const stuck = startConsumer({
		intervalMs: 1,
		emit: () => {},
		run: () => new Promise<Response>(() => {}),
	});
	await wait(10);
	const started = performance.now();
	await stuck.stop(30);
	hung = performance.now() - started < 200;
	expect(hung).toBe(true);
});

test("media purges run after notifications and report their own failure", async () => {
	const order: string[] = [];
	const ok = await runBackgroundConsumers({
		deletions: async () => [],
		notifications: async () => {
			order.push("notifications");
			return { examined: 0, delivered: 0, failed: 0 };
		},
		media: async () => {
			order.push("media");
			return { examined: 3, purged: 2, failed: 1 };
		},
	});
	expect(order).toEqual(["notifications", "media"]);
	expect(ok.media).toEqual({ examined: 3, purged: 2, failed: 1 });
	const failed = await runBackgroundConsumers({
		deletions: async () => [],
		notifications: async () => ({ examined: 0, delivered: 0, failed: 0 }),
		media: async () => {
			throw new TypeError("storage");
		},
	});
	expect(failed.media).toEqual({
		examined: 0,
		purged: 0,
		failed: 0,
		error: "TypeError",
	});
});

test("outbox gauges are reported, failures keep only the error name", async () => {
	const ok = await runBackgroundConsumers({
		deletions: async () => [],
		notifications: async () => ({ examined: 0, delivered: 0, failed: 0 }),
		outbox: async () => ({ pending: 3, failed: 1 }),
	});
	expect(ok.outbox).toEqual({ pending: 3, failed: 1 });
	const failing = await runBackgroundConsumers({
		deletions: async () => [],
		notifications: async () => ({ examined: 0, delivered: 0, failed: 0 }),
		outbox: async () => {
			throw new TypeError("key=secret");
		},
	});
	expect(failing.outbox).toEqual({ error: "TypeError" });
	expect(JSON.stringify(failing)).not.toContain("secret");
});

test("outbox gauges are refreshed at most once per interval", async () => {
	let clock = 0;
	let reads = 0;
	const counts = throttledCounts(
		async () => ({ pending: ++reads, failed: 0 }),
		1000,
		() => clock,
	);
	expect(await counts()).toEqual({ pending: 1, failed: 0 });
	clock = 999;
	expect(await counts()).toBeUndefined();
	clock = 1000;
	expect(await counts()).toEqual({ pending: 2, failed: 0 });
});

test("the worker keeps the last outbox gauge for the metrics window", async () => {
	const events: string[] = [];
	const consumer = startConsumer({
		intervalMs: 1,
		emit: (event) => events.push(event),
		run: () =>
			Response.json({
				deletions: { steps: 0, done: 0 },
				notifications: { examined: 0 },
				outbox: { pending: 4, failed: 2 },
			}),
	});
	expect(consumer.outbox()).toBeUndefined();
	await wait(20);
	await consumer.stop();
	expect(consumer.outbox()).toEqual({ pending: 4, failed: 2 });
	expect(events).toEqual([]);
});

test("the media reclaim runs last, only when due, and reports its counters only", async () => {
	const order: string[] = [];
	const base = {
		deletions: async () => [],
		notifications: async () => {
			order.push("notifications");
			return { examined: 0, delivered: 0, failed: 0 };
		},
		media: async () => {
			order.push("media");
			return { examined: 0, purged: 0, failed: 0 };
		},
		outbox: async () => {
			order.push("outbox");
			return { pending: 0, failed: 0 };
		},
	};
	const ran = await runBackgroundConsumers({
		...base,
		reclaim: async () => {
			order.push("reclaim");
			return { scanned: 4, reclaimed: 2, skipped: 1, failed: 1, more: true };
		},
	});
	expect(order).toEqual(["notifications", "media", "outbox", "reclaim"]);
	expect(ran.reclaim).toEqual({
		scanned: 4,
		reclaimed: 2,
		skipped: 1,
		failed: 1,
	});
	const throttled = await runBackgroundConsumers({
		...base,
		reclaim: async () => undefined,
	});
	expect("reclaim" in throttled).toBe(false);
	const failing = await runBackgroundConsumers({
		...base,
		reclaim: async () => {
			throw new TypeError("key=secret");
		},
	});
	expect(failing.reclaim).toEqual({ error: "TypeError" });
	expect(JSON.stringify(failing)).not.toContain("secret");
});

test("a throttled run comes back sooner only while it reports more work", async () => {
	let clock = 0;
	const batches = [{ more: true }, { more: true }, { more: false }];
	let runs = 0;
	const reclaim = throttledCounts(
		async () => batches[runs++] ?? { more: false },
		3_600_000,
		() => clock,
		(batch) => (batch.more ? 60_000 : undefined),
	);
	// The first tick after boot runs; a full page asks for the next one a minute later.
	expect(await reclaim()).toEqual({ more: true });
	clock = 59_999;
	expect(await reclaim()).toBeUndefined();
	clock = 60_000;
	expect(await reclaim()).toEqual({ more: true });
	clock = 120_000;
	expect(await reclaim()).toEqual({ more: false });
	// Drained: back to the hourly interval.
	clock = 120_000 + 3_599_999;
	expect(await reclaim()).toBeUndefined();
	clock = 120_000 + 3_600_000;
	expect(await reclaim()).toEqual({ more: false });
	expect(runs).toBe(4);
});

test("the worker logs one line per reclaim run, even when it found nothing", async () => {
	const events: [string, Record<string, unknown>][] = [];
	const idle = {
		deletions: { steps: 0, done: 0 },
		notifications: { examined: 0 },
	};
	const reclaim = { scanned: 0, reclaimed: 0, skipped: 0, failed: 0 };
	let runs = 0;
	const consumer = startConsumer({
		intervalMs: 1,
		emit: (event, fields) => events.push([event, fields]),
		run: () => Response.json(runs++ === 1 ? { ...idle, reclaim } : idle),
	});
	await wait(40);
	await consumer.stop();
	expect(runs).toBeGreaterThan(2);
	expect(events).toHaveLength(1);
	expect(events[0]?.[0]).toBe("consumer");
	expect(events[0]?.[1].reclaim).toEqual(reclaim);
});
