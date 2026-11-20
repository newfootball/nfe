import { afterEach, expect, spyOn, test } from "bun:test";
import {
	describeFailure,
	reportBoundaryFailure,
	safeRequestId,
	takeBoundaryFailures,
} from "../server/failures";
import {
	decodePath,
	forwardRequest,
	requestIdHeader,
	withRequestId,
} from "../server/request";
import { breachedThresholds, createRequestMetrics } from "../server/telemetry";
import { searchCities } from "../src/lib/geo.server";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
	takeBoundaryFailures();
});

test("malformed percent escapes decode to nothing so the server answers 400", () => {
	expect(decodePath("/fr/%E0")).toBeUndefined();
	expect(decodePath("/fr/%")).toBeUndefined();
	expect(decodePath("/fr/caf%C3%A9")).toBe("/fr/café");
});

test("responses carry the request id, including immutable ones", () => {
	const plain = withRequestId(new Response("ok"), "abc12345");
	expect(plain.headers.get(requestIdHeader)).toBe("abc12345");
	const redirect = withRequestId(
		Response.redirect("https://nfe-foot.example/fr", 308),
		"def67890",
	);
	expect(redirect.status).toBe(308);
	expect(redirect.headers.get("location")).toBe("https://nfe-foot.example/fr");
	expect(redirect.headers.get(requestIdHeader)).toBe("def67890");
});

test("the forwarded request id replaces any client-supplied value", async () => {
	const request = new Request("http://internal/fr/feed", {
		method: "POST",
		headers: { [requestIdHeader]: "forged", "content-type": "text/plain" },
		body: "payload",
	});
	const forwarded = forwardRequest(
		request,
		new URL("https://nfe-foot.example/fr/feed"),
		"abc12345",
	);
	expect(forwarded.url).toBe("https://nfe-foot.example/fr/feed");
	expect(forwarded.headers.get(requestIdHeader)).toBe("abc12345");
	expect(forwarded.headers.get("content-type")).toBe("text/plain");
	expect(await forwarded.text()).toBe("payload");
});

test("failure descriptions keep name, module, id and stack but redact secrets and PII", () => {
	const error = new TypeError(
		"fetch failed for player@example.com with password=hunter2 Bearer abc.def",
	);
	const described = describeFailure("feed", error, "abc12345");
	expect(described).toMatchObject({
		module: "feed",
		id: "abc12345",
		name: "TypeError",
	});
	expect(described.message).not.toContain("player@example.com");
	expect(described.message).not.toContain("hunter2");
	expect(described.message).not.toContain("abc.def");
	expect(described.stack.length).toBeGreaterThan(0);
	expect(described.stack.every((line) => line.startsWith("at "))).toBe(true);
	expect(JSON.stringify(described)).not.toContain("hunter2");
	expect(describeFailure("geo", "boom", "bad id\n")).toMatchObject({
		id: null,
		name: "string",
		message: "",
		stack: [],
	});
	expect(safeRequestId("x".repeat(65))).toBeUndefined();
});

test("a failure log names the SDK error type and failure reason labels only", () => {
	const appwrite = Object.assign(new Error("Attribute not found"), {
		code: 400,
		type: "general_query_invalid",
	});
	expect(describeFailure("feed", appwrite)).toMatchObject({
		code: 400,
		type: "general_query_invalid",
	});
	const config = Object.assign(new Error("Authentication request failed"), {
		reason: "unavailable",
	});
	expect(describeFailure("messaging", config)).toMatchObject({
		reason: "unavailable",
	});
	const unsafe = Object.assign(new Error("x"), {
		type: "Bearer abc def",
		reason: "x".repeat(80),
	});
	const described = describeFailure("feed", unsafe);
	expect(described).not.toHaveProperty("type");
	expect(described).not.toHaveProperty("reason");
});

test("each boundary failure is logged once and counted until metrics flush", () => {
	const lines: string[] = [];
	reportBoundaryFailure(
		"messaging",
		new Error("down"),
		"abc12345",
		(l) => void lines.push(l),
	);
	reportBoundaryFailure("messaging", new Error("down"), undefined, () => {
		throw new Error("closed stdout");
	});
	expect(lines).toHaveLength(1);
	expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({
		event: "boundary_failure",
		module: "messaging",
		id: "abc12345",
		name: "Error",
		message: "down",
	});
	expect(takeBoundaryFailures()).toBe(2);
	expect(takeBoundaryFailures()).toBe(0);
});

test("a failing upstream behind a boundary is logged and still answers unavailable", async () => {
	globalThis.fetch = (() =>
		Promise.reject(
			new Error("connect ECONNREFUSED"),
		)) as unknown as typeof fetch;
	const write = spyOn(process.stdout, "write").mockImplementation(() => true);
	try {
		const result = await searchCities({
			q: "Zzyzx-observability",
			locale: "fr",
		});
		expect(result).toEqual({ ok: false, error: "unavailable" });
		const logged = write.mock.calls
			.map(([line]) => String(line))
			.find((line) => line.includes('"boundary_failure"'));
		expect(JSON.parse(logged ?? "{}")).toMatchObject({
			module: "geo",
			name: "Error",
			message: "connect ECONNREFUSED",
		});
	} finally {
		write.mockRestore();
	}
	expect(takeBoundaryFailures()).toBe(1);
});

test("boundary failures count as errors and breach their own threshold", () => {
	const metrics = createRequestMetrics(() => 0);
	for (let i = 0; i < 40; i++) {
		metrics.begin();
		metrics.end(200, 5);
	}
	const window = metrics.flush(12);
	expect(window).toMatchObject({ boundaryFailures: 12, errorRate: 0.3 });
	expect(breachedThresholds(window, { rssBytes: 1, heapUsedBytes: 1 })).toEqual(
		["error_rate", "boundary_failures"],
	);
	const quiet = createRequestMetrics(() => 0);
	quiet.begin();
	quiet.end(200, 5);
	const night = quiet.flush(10);
	expect(night.errorRate).toBe(1);
	expect(breachedThresholds(night, { rssBytes: 1, heapUsedBytes: 1 })).toEqual([
		"boundary_failures",
	]);
});
