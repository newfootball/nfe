import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_TITLE, statusTitle, titleHead } from "../src/lib/page-title";
import { pageTitleMessages } from "../src/lib/page-title-messages";

const ok = { status: "success" as const, params: { locale: "fr" } };

describe("page titles", () => {
	test("titleHead names the page in the route locale", () => {
		expect(titleHead(ok, "fr", "messages")).toEqual({
			meta: [{ title: "Messages | NFE" }],
		});
		expect(titleHead(ok, "en", "signIn")).toEqual({
			meta: [{ title: "Sign in | NFE" }],
		});
		expect(titleHead(ok, "fr", "signIn")).toEqual({
			meta: [{ title: "Connexion | NFE" }],
		});
	});

	test("titleHead defers to the root on error and not-found", () => {
		expect(titleHead({ ...ok, status: "error" }, "fr", "profile")).toEqual({});
		expect(titleHead({ ...ok, status: "notFound" }, "fr", "profile")).toEqual(
			{},
		);
		expect(titleHead({ ...ok, _notFound: true }, "fr", "profile")).toEqual({});
	});

	test("statusTitle names error and not-found pages", () => {
		const root = { status: "success" as const, params: {} };
		expect(statusTitle([root, ok])).toBe(SITE_TITLE);
		expect(statusTitle([root, { ...ok, status: "error" }])).toBe(
			"Une erreur est survenue | NFE",
		);
		expect(
			statusTitle([
				root,
				{ status: "success", _notFound: true, params: { locale: "en" } },
			]),
		).toBe("Page not found | NFE");
		expect(
			statusTitle([{ ...root, status: "notFound", params: { locale: "es" } }]),
		).toBe("Page introuvable | NFE");
	});

	test("every page title is localized", () => {
		for (const key of Object.keys(pageTitleMessages.fr))
			expect(
				pageTitleMessages.en[key as keyof typeof pageTitleMessages.en],
			).toBeTruthy();
	});

	test("every rendered locale route declares a head", () => {
		const routes = join(import.meta.dir, "../src/routes");
		const missing = readdirSync(routes)
			.filter(
				(file) => /^\$locale.*\.tsx$/.test(file) && file !== "$locale.tsx",
			)
			.filter((file) => {
				const text = readFileSync(join(routes, file), "utf8");
				return (
					/\bcomponent:/.test(text) &&
					!/\bhead:/.test(text) &&
					!/legalRouteOptions\(/.test(text)
				);
			});
		expect(missing).toEqual([]);
	});
});
