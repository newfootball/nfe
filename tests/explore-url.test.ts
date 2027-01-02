import { expect, test } from "bun:test";
import { createMemoryHistory, deepEqual } from "@tanstack/react-router";
import { getRouter } from "../src/router";

function routerAt(path: string) {
	const router = getRouter();
	router.update({
		...router.options,
		history: createMemoryHistory({ initialEntries: [path] }),
	});
	return router;
}

test("explore canonical URL keeps no default search params", () => {
	const router = routerAt("/fr/explore");
	const location = router.buildLocation({
		to: "/$locale/explore",
		params: { locale: "fr" },
		search: { q: "", tab: "top", sort: "for-you" },
	});
	expect(location.href).toBe("/fr/explore");
});

test("explore keeps non-default search params", () => {
	const router = routerAt("/en/explore");
	const location = router.buildLocation({
		to: "/$locale/explore",
		params: { locale: "en" },
		search: { q: "messi", tab: "users" },
	});
	expect(location.href).toBe("/en/explore?q=messi&tab=users");
});

test("explore keeps the author type on the posts tab", () => {
	const router = routerAt("/fr/explore");
	const location = router.buildLocation({
		to: "/$locale/explore",
		params: { locale: "fr" },
		search: { q: "", tab: "posts", type: "CLUB" },
	});
	expect(location.href).toBe("/fr/explore?tab=posts&type=CLUB");
});

test("explore keeps a non-default sort", () => {
	const router = routerAt("/fr/explore");
	const location = router.buildLocation({
		to: "/$locale/explore",
		params: { locale: "fr" },
		search: { q: "", tab: "top", sort: "popular" },
	});
	expect(location.href).toBe("/fr/explore?sort=popular");
});

for (const path of ["/fr/explore", "/fr/admin", "/fr/sign-in"]) {
	test(`${path} server canonical adds no default search params`, () => {
		const router = routerAt(path);
		const location = router.buildLocation({
			to: path,
			search: true,
			params: true,
			_includeValidateSearch: true,
		} as never);
		expect(location.href).toBe(path);
	});
}

test("sign-in keeps a real returnTo", () => {
	const router = routerAt("/fr/sign-in?returnTo=%2Ffr%2Fprofile");
	const location = router.buildLocation({
		to: "/fr/sign-in",
		search: true,
		params: true,
		_includeValidateSearch: true,
	} as never);
	expect(location.href).toBe("/fr/sign-in?returnTo=%2Ffr%2Fprofile");
});

const tabs = ["top", "users", "posts"] as const;
function activeTabs(path: string) {
	const history = createMemoryHistory({ initialEntries: [path] });
	const router = getRouter();
	router.update({ ...router.options, history });
	const current = router.parseLocation(history.location).search;
	const search = { q: "", tab: "top", sort: "for-you", ...current };
	return tabs.filter((tab) => {
		const next = router.buildLocation({
			to: "/$locale/explore",
			params: { locale: "fr" },
			search: { ...search, tab },
		} as never);
		return deepEqual(current, next.search, false);
	});
}

for (const [path, tab] of [
	["/fr/explore", "top"],
	["/fr/explore?tab=users", "users"],
	["/fr/explore?q=messi&tab=posts", "posts"],
	["/fr/explore?sort=popular", "top"],
] as const) {
	test(`${path} marks only the ${tab} tab active with exact matching`, () => {
		expect(activeTabs(path)).toEqual([tab]);
	});
}

test("default explore entry point opens the All tab", () => {
	const router = routerAt("/fr");
	const location = router.buildLocation({
		to: "/$locale/explore",
		params: { locale: "fr" },
	} as never);
	expect(location.href).toBe("/fr/explore");
});
