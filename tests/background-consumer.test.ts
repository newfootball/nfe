import { expect, test } from "bun:test";
import { isInternalPath, startConsumer } from "../server/consumer";
import {
	internalConsumerAuthorized,
	runBackgroundConsumers,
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
