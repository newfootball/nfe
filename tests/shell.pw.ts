import { expect, test } from "@playwright/test";

// Keep network fault injection observable; platform suites exercise the real worker.
test.use({ serviceWorkers: "block" });

test("SSR renders both languages and isolates concurrent readers", async ({
	request,
}) => {
	const responses = await Promise.all(
		Array.from({ length: 8 }, (_, index) => {
			const reader = `reader-${index}`;
			return request
				.get(index % 2 ? "/en" : "/fr", {
					headers: { Cookie: `nfe-shell-reader=${reader}` },
				})
				.then(async (response) => ({
					response,
					reader,
					html: await response.text(),
					index,
				}));
		}),
	);
	for (const { response, reader, html, index } of responses) {
		expect(response.status()).toBe(200);
		expect(response.headers()["cache-control"]).toContain("no-store");
		expect(html).toContain(
			index % 2 ? "Football starts here" : "Le football commence ici",
		);
		expect(html).toContain(`>${reader}</p>`);
		for (let other = 0; other < 8; other++)
			if (other !== index) expect(html).not.toContain(`reader-${other}`);
	}
	const anonymous = await (await request.get("/fr")).text();
	expect(anonymous).not.toContain("visitor");
	expect(anonymous).not.toContain('data-testid="reader"');
	const missing = await request.get("/fr/missing");
	expect(missing.status()).toBe(404);
	expect(await missing.text()).toContain("Page introuvable");
	expect(await missing.text()).toContain(
		"<title>Page introuvable | NFE</title>",
	);
	const invalid = await request.get("/es");
	expect(invalid.status()).toBe(404);
	expect(await invalid.text()).toContain("Page introuvable");
});

test("renders localized 404 pages inside the locale layout", async ({
	page,
}) => {
	for (const [path, locale, heading, home] of [
		["/fr/user/_unknown", "fr", "Page introuvable", "Retour à l'accueil"],
		["/en/user/_unknown", "en", "Page not found", "Back to home"],
		["/en/missing", "en", "Page not found", "Back to home"],
	] as const) {
		const response = await page.goto(path);
		expect(response?.status()).toBe(404);
		await expect(page.getByRole("heading", { name: heading })).toBeVisible();
		await expect(page.getByRole("banner")).toBeVisible();
		await expect(
			page
				.getByRole("navigation", {
					name: locale === "fr" ? "Navigation principale" : "Main navigation",
				})
				.first(),
		).toBeVisible();
		await expect(page.getByRole("link", { name: home })).toHaveAttribute(
			"href",
			`/${locale}`,
		);
	}
});

test("hydrates, navigates without document reload, and persists theme", async ({
	page,
	context,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	page.on("console", (message) => {
		if (/content security policy/i.test(message.text()))
			errors.push(message.text());
	});
	await context.addCookies([
		{
			name: "nfe-shell-reader",
			value: "browser-reader",
			url: "http://127.0.0.1:3501",
		},
	]);
	const document = await page.goto("/fr");
	const headers = document?.headers() ?? {};
	const nonce = /'nonce-([^']+)'/.exec(
		headers["content-security-policy"] ?? "",
	)?.[1];
	expect(nonce).toBeTruthy();
	expect(headers["content-security-policy"]).toContain(
		"frame-ancestors 'none'",
	);
	expect(headers["x-frame-options"]).toBe("DENY");
	expect(headers["x-content-type-options"]).toBe("nosniff");
	const scripts = ((await document?.text()) ?? "")
		.match(/<script\b[^>]*>/g)
		?.filter((tag) => !tag.includes('type="application/ld+json"'));
	expect(scripts?.length).toBeGreaterThan(0);
	for (const tag of scripts ?? []) expect(tag).toContain(`nonce="${nonce}"`);
	await expect(page.getByTestId("reader")).toHaveText("browser-reader");
	// A value on window disappears on full-document navigation.
	await page.evaluate(() => {
		Object.assign(window, { navigationWitness: "alive" });
	});
	await page.getByRole("link", { name: "English", exact: true }).click();
	await expect(page).toHaveURL(/\/en$/);
	await expect(
		page.getByRole("heading", { name: "Football starts here" }),
	).toBeVisible();
	expect(
		await page.evaluate(() => Reflect.get(window, "navigationWitness")),
	).toBe("alive");
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await page.getByRole("button", { name: "Change theme" }).click();
	const theme = await page.locator("html").getAttribute("class");
	await page.reload();
	await expect(page.locator("html")).toHaveAttribute("class", theme ?? "");
	expect(errors).toEqual([]);
});

test("renders a recoverable error inside the locale layout when a server read fails", async ({
	page,
}) => {
	await page.goto("/fr/missing");
	await page.route("**/_serverFn/**", (route) => route.abort());
	await page
		.getByRole("banner")
		.getByRole("link", { name: "Next Football Experience", exact: true })
		.click();
	const alert = page.getByRole("alert");
	await expect(
		alert.getByRole("heading", { name: "Une erreur est survenue" }),
	).toBeVisible();
	await expect(page.getByRole("banner")).toBeVisible();
	await expect(
		alert.getByRole("link", { name: "Retour à l'accueil" }),
	).toHaveAttribute("href", "/fr");
	await page.unroute("**/_serverFn/**");
	await alert.getByRole("button", { name: "Réessayer" }).click();
	await expect(
		page.getByRole("heading", { name: "Le football commence ici" }),
	).toBeVisible();
});
