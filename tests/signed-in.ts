import { expect, type Page } from "@playwright/test";

export async function expectSignedInAs(page: Page, id: string, locale = "en") {
	await expect(page).toHaveURL(new RegExp(`/${locale}/profile$`));
	await expect(
		page.getByRole("link", {
			name:
				locale === "fr" ? "Voir mon profil public" : "View my public profile",
			exact: true,
		}),
	).toHaveAttribute("href", `/${locale}/user/${id}`);
}

export async function expectOnboarding(page: Page, locale = "en") {
	await expect(page).toHaveURL(new RegExp(`/${locale}/onboarding$`));
}
