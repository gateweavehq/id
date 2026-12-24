import { expect, test } from "@playwright/test";
import { PERSON } from "./fixtures";
import { clientAddressFor, watch } from "./helpers";

test.use({ locale: "tr-TR" });

test("the Turkish credential form signs in after hydration", async ({ page, context }) => {
	await clientAddressFor(context, "203.0.113.42");
	const problems = await watch(page);
	await page.goto("/login", { waitUntil: "networkidle" });

	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(page.locator("main")).toHaveAttribute("lang", "tr");
	await expect(page.getByRole("heading", { name: "Gateweave ID’ye giriş yapın" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Geçiş anahtarı kullan" })).toBeVisible();
	await expect(page.getByRole("link", { name: "Parolanızı mı unuttunuz?" })).toHaveAttribute(
		"href",
		"/forgot-password",
	);
	await expect(page.getByRole("link", { name: "Hesap oluşturun" })).toBeVisible();
	await expect(page.locator("footer")).toHaveAttribute("lang", "en");
	await expect(page.getByRole("navigation", { name: "Legal" }).getByText("Terms")).toBeVisible();

	const submit = page.getByRole("button", { name: "Giriş yap", exact: true });
	await expect(submit).toBeEnabled();
	await page.getByLabel("E-posta").fill(PERSON.email);
	// What the server answers is in Turkish too.
	await page.getByLabel("Parola").fill("not-the-password");
	await submit.click();
	await expect(page.getByRole("alert")).toHaveText("E-posta veya parola hatalı");
	await page.getByLabel("Parola").fill(PERSON.password);
	await submit.click();
	await expect(page).toHaveURL(/\/account$/);
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	expect(problems).toEqual([]);
});

test("a refusal is in Turkish, and the next page is in English as before", async ({ page }) => {
	await page.goto("/login?error=access_denied", { waitUntil: "networkidle" });
	await expect(page.getByRole("alert")).toHaveText("GitHub ile giriş yapmamayı seçtiniz.");
	await page.getByRole("link", { name: "Hesap oluşturun" }).click();
	await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
	await expect(page.getByRole("main")).not.toHaveAttribute("lang", "tr");
	await expect(page.getByText("GitHub ile")).toHaveCount(0);
});
