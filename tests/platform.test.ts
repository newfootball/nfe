import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { detectLocale } from "../src/lib/locale-policy";
import {
	formatPlatformMessage,
	translatePlatform,
} from "../src/lib/platform-i18n";
import { PLATFORM_CACHE, serviceWorker } from "../src/lib/platform-pwa";
import en from "../src/messages/en.json";
import fr from "../src/messages/fr.json";

test("cookie wins; language quality, regions, invalid and zero weights are bounded", () => {
	expect(detectLocale("fr", "en-US,en;q=0.8")).toBe("fr");
	expect(detectLocale("en", "fr")).toBe("en");
	expect(detectLocale("es", "de, en-GB;q=0.9, fr;q=0.8")).toBe("en");
	expect(detectLocale(null, "en;q=0,fr;q=0.1")).toBe("fr");
	expect(detectLocale(null, "en;q=2,fr;q=bogus,*")).toBe("fr");
	expect(detectLocale(null, "en;q=.8,fr;q=.8")).toBe("en");
	expect(detectLocale(null, null)).toBe("fr");
});
function flatten(object: unknown, prefix = ""): Record<string, string> {
	return Object.fromEntries(
		Object.entries(object as Record<string, unknown>).flatMap(([key, value]) =>
			typeof value === "string"
				? [[`${prefix}${key}`, value]]
				: Object.entries(flatten(value, `${prefix}${key}.`)),
		),
	);
}
test("all preserved FR/EN dictionary keys and ICU messages format independently of Next", () => {
	const dictionaries = { fr: flatten(fr), en: flatten(en) };
	expect(Object.keys(dictionaries.fr).sort()).toEqual(
		Object.keys(dictionaries.en).sort(),
	);
	for (const locale of ["fr", "en"] as const) {
		for (const [key, message] of Object.entries(dictionaries[locale])) {
			if (message.includes(", plural,")) {
				for (const count of [0, 1, 2, 1000]) {
					const result = translatePlatform(locale, key, { count });
					expect(typeof result).toBe("string");
					expect(result).not.toContain("{count");
				}
			}
		}
	}
	expect(
		formatPlatformMessage(
			"fr",
			"{count, plural, =0 {Aucun} one {# but} other {# buts}}",
			{ count: 2 },
		),
	).toBe("2 buts");
	expect(
		formatPlatformMessage(
			"en",
			"{role, select, coach {Coach} other {Player}}: {value, number}",
			{ role: "coach", value: 1234 },
		),
	).toBe("Coach: 1,234");
	expect(() => translatePlatform("en", "__proto__.x")).toThrow();
	expect(() => formatPlatformMessage("en", "Hello {name}")).toThrow();
});

test("preserved ICU exact-zero, singular, plural and interpolation outputs", () => {
	expect(
		translatePlatform("fr", "posts.post-actions.comments-count", { count: 0 }),
	).toBe("Aucun commentaire");
	expect(
		translatePlatform("en", "posts.post-actions.comments-count", { count: 0 }),
	).toBe("No comments");
	expect(
		translatePlatform("fr", "posts.post-actions.likes-count", { count: 2 }),
	).toBe("2 j'aime");
	expect(
		translatePlatform("en", "posts.post-actions.likes-count", { count: 1 }),
	).toBe("1 like");
	expect(
		translatePlatform("en", "posts.post-actions.likes-count", { count: 2 }),
	).toBe("2 likes");
	expect(
		translatePlatform("fr", "explore.no-results", { query: "Équipe" }),
	).toBe("Aucun résultat pour « Équipe »");
	expect(
		formatPlatformMessage("en", "{when, date, ::yyyyMMdd}", {
			when: new Date("2026-10-30T00:30:00Z"),
		}),
	).toBe("10/30/2026");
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

test("activation purges older caches and enables navigation preload", async () => {
	const worker = loadWorker();
	let done: Promise<unknown> | undefined;
	worker.handlers.get("activate")?.({
		waitUntil: (promise: Promise<unknown>) => {
			done = promise;
		},
	});
	await done;
	expect(PLATFORM_CACHE).toBe("nfe-start-public-v3");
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
