import { expect, test } from "@playwright/test";

test("historical pages expose localized content and metadata without JavaScript", async ({
	browser,
	baseURL,
}) => {
	for (const locale of ["fr", "en"]) {
		const context = await browser.newContext({
			javaScriptEnabled: false,
			locale: locale === "fr" ? "fr-FR" : "en-GB",
			extraHTTPHeaders: { "Accept-Language": locale },
		});
		const page = await context.newPage();
		for (const path of [
			"about-us",
			"contact",
			"legal-notice",
			"privacy",
			"terms",
			"sales-terms",
			"cookies",
			"glossary",
			locale === "fr" ? "glossary/gardien" : "glossary/goalkeeper",
			"site-map",
		].map((rest) => `${locale}/${rest}`)) {
			const response = await page.goto(`${baseURL}/${path}`);
			expect(response?.status()).toBe(200);
			await expect(page.locator("html")).toHaveAttribute("lang", locale);
			await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
			await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
				"href",
				`${baseURL}/${path}`,
			);
			await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
				"content",
				/.+/,
			);
			await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
				"content",
				"noindex, nofollow",
			);
			const twin = path.replace(/^(fr|en)/, locale === "fr" ? "en" : "fr");
			if (!path.includes("glossary/"))
				await expect(
					page.locator(
						`link[rel="alternate"][hreflang="${locale === "fr" ? "en" : "fr"}"]`,
					),
				).toHaveAttribute("href", `${baseURL}/${twin}`);
			await expect(
				page.locator('link[rel="alternate"][hreflang="x-default"]'),
			).toHaveAttribute(
				"href",
				/\/(about-us|contact|legal-notice|privacy|terms|sales-terms|cookies|glossary|site-map|clubs|players)/,
			);
			await expect(page.locator('header a[href="/sign-up"]')).toBeVisible();
		}
		for (const legacy of ["about-us", "players/city/paris?page=2"]) {
			const redirect = await context.request.get(`${baseURL}/${legacy}`, {
				maxRedirects: 0,
			});
			expect(redirect.status()).toBeGreaterThanOrEqual(300);
			expect(redirect.status()).toBeLessThan(400);
			expect(redirect.headers().location).toBe(`/${locale}/${legacy}`);
		}
		expect((await page.goto(`${baseURL}/de/about-us`))?.status()).toBe(404);
		expect((await page.goto(`${baseURL}/splash`))?.status()).toBe(200);
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
			"href",
			`${baseURL}/splash`,
		);
		await page.locator('a[href="/splash/continue"]').click();
		expect(
			(await context.cookies()).find((cookie) => cookie.name === "seen_splash")
				?.value,
		).toBe("true");
		await expect(page).toHaveURL(new RegExp(`/${locale}$`));
		await page.goto(`${baseURL}/${locale}/about-us`);
		const signupResponse = page.waitForResponse(
			(response) =>
				response.url() === `${baseURL}/sign-up` &&
				response.request().isNavigationRequest(),
		);
		await page.locator('header a[href="/sign-up"]').click();
		expect((await signupResponse).status()).toBe(200);
		await expect(page).toHaveURL(`${baseURL}/sign-up`);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			locale === "fr" ? "Inscription" : "Sign up",
		);
		await expect(page.locator('input[name="name"]')).toBeVisible();
		await expect(page.locator('input[name="password"]')).toHaveAttribute(
			"autocomplete",
			"new-password",
		);
		const credentialForm = page.locator('form:has(input[name="password"])');
		await expect(credentialForm).toHaveAttribute("method", "post");
		await expect(
			credentialForm.getByRole("button", {
				name: locale === "fr" ? "Inscription" : "Sign up",
				exact: true,
			}),
		).toBeDisabled();
		await context.close();
	}
});

test("splash hydrates and continues automatically; robots deny indexing", async ({
	page,
	request,
	baseURL,
}) => {
	await page.context().addCookies([
		{
			name: "NEXT_LOCALE",
			value: "fr",
			url: baseURL ?? "http://127.0.0.1:3501",
		},
	]);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/splash");
	// Observe the real 10-second timer, including hydration, on slower CI hosts.
	await expect(page).toHaveURL(/\/fr$/, { timeout: 20_000 });
	expect(
		(await page.context().cookies()).some(
			(cookie) => cookie.name === "seen_splash",
		),
	).toBe(true);
	expect(errors).toEqual([]);
	const robots = await request.get("/robots.txt");
	expect(await robots.text()).toBe("User-agent: *\nDisallow: /\n");
});

test("historical signup reuses the hydrated auth form in both languages", async ({
	browser,
	baseURL,
}) => {
	for (const locale of ["fr", "en"]) {
		const context = await browser.newContext({
			locale: locale === "fr" ? "fr-FR" : "en-GB",
			extraHTTPHeaders: { "Accept-Language": locale },
		});
		const page = await context.newPage();
		await page.goto(`${baseURL}/sign-up?returnTo=/${locale}/profile`);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			locale === "fr" ? "Inscription" : "Sign up",
		);
		await page
			.getByRole("button", {
				name: locale === "fr" ? "Connexion" : "Sign in",
				exact: true,
			})
			.click();
		await expect(page.locator('input[name="name"]')).toHaveCount(0);
		await expect(page.locator('input[name="password"]')).toHaveAttribute(
			"autocomplete",
			"current-password",
		);
		await page
			.getByRole("button", {
				name: locale === "fr" ? "Inscription" : "Sign up",
				exact: true,
			})
			.click();
		await expect(page.locator('input[name="name"]')).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`returnTo=.*${locale}.*profile`));
		await page.goto(`${baseURL}/${locale}/sign-in`);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			locale === "fr" ? "Connexion" : "Sign in",
		);
		await expect(page.locator('input[name="name"]')).toHaveCount(0);
		await context.close();
	}
});

test("sign-in submit stays disabled until the form is hydrated", async ({
	browser,
	baseURL,
}) => {
	const noScript = await browser.newContext({ javaScriptEnabled: false });
	const cold = await noScript.newPage();
	await cold.goto(`${baseURL}/fr/sign-in`);
	await expect(
		cold.getByRole("button", { name: "Connexion", exact: true }),
	).toBeDisabled();
	await noScript.close();

	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto(`${baseURL}/fr/sign-in`);
	await expect(
		page.getByRole("button", { name: "Connexion", exact: true }),
	).toBeEnabled();
	await context.close();
});

test("glossary terms resolve from either language id and unknown ids 404", async ({
	browser,
	baseURL,
}) => {
	for (const [locale, slug, own, term] of [
		["fr", "goalkeeper", "gardien", "Gardien de but"],
		["en", "gardien", "goalkeeper", "Goalkeeper"],
	] as const) {
		const context = await browser.newContext({
			javaScriptEnabled: false,
			locale: locale === "fr" ? "fr-FR" : "en-GB",
			extraHTTPHeaders: { "Accept-Language": locale },
		});
		const page = await context.newPage();
		const foreign = await context.request.get(
			`${baseURL}/${locale}/glossary/${slug}`,
			{ maxRedirects: 0 },
		);
		expect(foreign.status()).toBe(301);
		expect(foreign.headers().location).toBe(`/${locale}/glossary/${own}`);
		expect((await page.goto(`${baseURL}/glossary/${slug}`))?.status()).toBe(
			200,
		);
		await expect(page).toHaveURL(`${baseURL}/${locale}/glossary/${own}`);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(term);
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
			"href",
			`${baseURL}/${locale}/glossary/${own}`,
		);
		await expect(
			page.locator('link[rel="alternate"][hreflang="x-default"]'),
		).toHaveAttribute(
			"href",
			`${baseURL}/glossary/${locale === "fr" ? own : slug}`,
		);
		await page.goto(`${baseURL}/${locale}/glossary`);
		await expect(
			page.locator(`a[href="/${locale}/glossary/${own}"]`),
		).toHaveCount(1);
		expect(
			(await page.goto(`${baseURL}/${locale}/glossary/unknown`))?.status(),
		).toBe(404);
		await context.close();
	}
});

test("legacy /private lands on the profile hub and header sign-in keeps the current page", async ({
	page,
	request,
	baseURL,
}) => {
	for (const locale of ["fr", "en"]) {
		const legacy = await request.get(`${baseURL}/${locale}/private`, {
			maxRedirects: 0,
		});
		expect(legacy.status()).toBeGreaterThanOrEqual(300);
		expect(legacy.status()).toBeLessThan(400);
		expect(legacy.headers().location).toBe(`/${locale}/profile`);
		await page.goto(`${baseURL}/${locale}/about`);
		await expect(
			page.locator(`header a[href^="/${locale}/sign-in"]`),
		).toHaveAttribute(
			"href",
			`/${locale}/sign-in?returnTo=%2F${locale}%2Fabout`,
		);
	}
	await expect(page.locator('a[href$="/private"]')).toHaveCount(0);
});
