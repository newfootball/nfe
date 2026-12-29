import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { detectLocale } from "../src/lib/locale-policy";
import { PLATFORM_CACHE, serviceWorker } from "../src/lib/platform-pwa";

test("cookie wins; language quality, regions, invalid and zero weights are bounded", () => {
	expect(detectLocale("fr", "en-US,en;q=0.8")).toBe("fr");
	expect(detectLocale("en", "fr")).toBe("en");
	expect(detectLocale("es", "de, en-GB;q=0.9, fr;q=0.8")).toBe("en");
	expect(detectLocale(null, "en;q=0,fr;q=0.1")).toBe("fr");
	expect(detectLocale(null, "en;q=2,fr;q=bogus,*")).toBe("fr");
	expect(detectLocale(null, "en;q=.8,fr;q=.8")).toBe("en");
	expect(detectLocale(null, null)).toBe("fr");
});
function loadWorker() {
	const handlers = new Map<string, (event: unknown) => void>();
	const fetched: unknown[][] = [];
	let preloadEnabled = false;
	const deleted: string[] = [];
	runInNewContext(serviceWorker, {
		URL,
		Response,
		caches: {
			keys: async () => ["nfe-start-public-v2", PLATFORM_CACHE],
			delete: async (name: string) => deleted.push(name),
		},
		self: {
			location: { origin: "https://app.example.test" },
			registration: {
				navigationPreload: {
					enable: async () => {
						preloadEnabled = true;
					},
				},
			},
			clients: { claim: async () => undefined },
			addEventListener: (name: string, handler: (event: unknown) => void) =>
				handlers.set(name, handler),
		},
		fetch: (...args: unknown[]) => {
			fetched.push(args);
			return Promise.resolve(new Response("network"));
		},
	});
	return {
		handlers,
		fetched,
		deleted,
		preloadEnabled: () => preloadEnabled,
	};
}

function dispatchFetch(
	handler: ((event: unknown) => void) | undefined,
	request: Request | { url: string; method: string; mode: string },
	preloadResponse?: Promise<Response | undefined>,
) {
	let response: Promise<Response> | undefined;
	handler?.({
		request,
		preloadResponse,
		respondWith: (value: Promise<Response>) => {
			response = value;
		},
	});
	return response;
}

test("worker leaves hashed /assets (JS, CSS, fonts) to the HTTP cache", () => {
	const worker = loadWorker();
	const handler = worker.handlers.get("fetch");
	for (const path of [
		"/assets/index-a1b2c3.js",
		"/assets/styles-d4e5f6.css",
		"/assets/oswald-latin-400-normal-0a1b2c.woff2",
	])
		expect(
			dispatchFetch(handler, new Request(`https://app.example.test${path}`)),
		).toBeUndefined();
	expect(worker.fetched).toHaveLength(0);
});

test("worker leaves only sized media images to the HTTP cache", () => {
	const worker = loadWorker();
	const handler = worker.handlers.get("fetch");
	const image = (path: string, destination = "image") => ({
		url: `https://app.example.test${path}`,
		method: "GET",
		mode: "no-cors",
		destination,
	});
	for (const path of ["/media/a1?w=96", "/post-media/p1/thumbnail?w=1080"])
		expect(dispatchFetch(handler, image(path))).toBeUndefined();
	expect(worker.fetched).toHaveLength(0);
	for (const request of [
		image("/media/a1"),
		image("/post-media/p1/video?w=96", "video"),
		image("/fr/explore?w=96"),
		image("/_serverFn/media/x?w=96", ""),
	])
		expect(dispatchFetch(handler, request)).toBeDefined();
	expect(worker.fetched).toHaveLength(4);
});

test("activation purges older caches and enables navigation preload", async () => {
	const worker = loadWorker();
	let done: Promise<unknown> | undefined;
	worker.handlers.get("activate")?.({
		waitUntil: (promise: Promise<unknown>) => {
			done = promise;
		},
	});
	await done;
	expect(PLATFORM_CACHE).toBe("nfe-start-public-v5");
	expect(worker.deleted).toEqual(["nfe-start-public-v2"]);
	expect(worker.preloadEnabled()).toBe(true);
});

test("navigations use the preload response, else the network without HTTP cache", async () => {
	const worker = loadWorker();
	const handler = worker.handlers.get("fetch");
	const navigation = {
		url: "https://app.example.test/fr",
		method: "GET",
		mode: "navigate",
	};
	const preloaded = await dispatchFetch(
		handler,
		navigation,
		Promise.resolve(new Response("preloaded")),
	);
	expect(await preloaded?.text()).toBe("preloaded");
	expect(worker.fetched).toHaveLength(0);
	const fallback = await dispatchFetch(
		handler,
		navigation,
		Promise.resolve(undefined),
	);
	expect(await fallback?.text()).toBe("network");
	expect(worker.fetched[0]?.[1]).toEqual({ cache: "no-store" });
});
