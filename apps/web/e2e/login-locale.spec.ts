import { expect, test } from "@playwright/test";
import { PERSON } from "./fixtures";
import { clientAddressFor, watch } from "./helpers";

test.use({ locale: "tr-TR" });

test("the Turkish credential form signs in after hydration", async ({ page, context }) => {
	await clientAddressFor(context, "203.0.113.42");
	const problems = await watch(page);
	await page.goto("/login", { waitUntil: "networkidle" });

	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(page.getByRole("heading", { name: "Gateweave ID’ye giriş yapın" })).toHaveAttribute(
		"lang",
		"tr",
	);
	await expect(page.locator('label[for="email"]')).toHaveAttribute("lang", "tr");
	await expect(page.locator('label[for="password"]')).toHaveAttribute("lang", "tr");
	const reset = page.getByRole("link", { name: "Parolanızı mı unuttunuz?" });
	await expect(reset).toHaveAttribute("lang", "tr");
	await expect(reset).toHaveAttribute("href", "/forgot-password");
	await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Legal" }).getByText("Terms")).toBeVisible();

	const submit = page.getByRole("button", { name: "Giriş yap", exact: true });
	await expect(submit).toHaveAttribute("lang", "tr");
	await expect(submit).toBeEnabled();
	await page.getByLabel("E-posta").fill(PERSON.email);
	await page.getByLabel("Parola").fill(PERSON.password);
	await submit.click();
	await expect(page).toHaveURL(/\/account$/);
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	expect(problems).toEqual([]);
});
