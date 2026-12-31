import { expect, test } from "./base";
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
	const legal = page.getByRole("navigation", { name: "Yasal" });
	await expect(legal.getByRole("link")).toHaveText(["Yasal bildirim", "Gizlilik", "Koşullar"]);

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

test("a refusal is in Turkish, and stays behind on the sign-up page", async ({ page }) => {
	await page.goto("/login?error=access_denied", { waitUntil: "networkidle" });
	await expect(page.getByRole("alert")).toHaveText("GitHub ile giriş yapmamayı seçtiniz.");
	await page.getByRole("link", { name: "Hesap oluşturun" }).click();
	await expect(page.getByRole("heading", { name: "Hesabınızı oluşturun" })).toBeVisible();
	await expect(page.getByRole("main")).toHaveAttribute("lang", "tr");
	await expect(page.getByText("GitHub ile giriş yapmamayı")).toHaveCount(0);
});

test("signing up asks for a code in Turkish, with the address where Turkish puts it", async ({
	page,
	context,
}) => {
	await clientAddressFor(context, "203.0.113.43");
	const problems = await watch(page);
	const email = `turkce-${Date.now()}@example.com`;
	await page.goto("/", { waitUntil: "networkidle" });
	await expect(page.locator("main")).toHaveAttribute("lang", "tr");
	await page.getByRole("link", { name: "Hesap oluşturun" }).click();

	await expect(page.getByRole("heading", { name: "Hesabınızı oluşturun" })).toBeVisible();
	await expect(page).toHaveTitle("Hesabınızı oluşturun · Gateweave ID");
	await expect(page.getByRole("navigation", { name: "Yasal" }).getByRole("link")).toHaveText([
		"Yasal bildirim",
		"Gizlilik",
		"Koşullar",
	]);
	await page.getByLabel("Ad", { exact: true }).fill("Ada Lovelace");
	await page.getByLabel("E-posta").fill(email);
	await page.getByRole("button", { name: "Bana bir kod gönder" }).click();

	await expect(page.getByRole("heading", { name: "Kodu girin" })).toBeVisible();
	await expect(page.locator("main p").first()).toHaveText(
		`${email} adresine kod gönderilebiliyorsa, kod yoldadır. Kod 10 dakika geçerlidir. Bu adresin zaten bir hesabı varsa, e-postada bunun yerine bu yazar ve giriş yapabilirsiniz. Gelmezse sonuncuyu kullanın ya da bir saat bekleyin.`,
	);
	await page.getByLabel("Kod", { exact: true }).fill("000000");
	await page.getByRole("button", { name: "Hesap oluştur" }).click();
	await expect(page.getByRole("alert")).toHaveText(
		"Kod yanlış ya da süresi dolmuş. Kontrol edin ya da yeni bir kod isteyin.",
	);
	expect(problems).toEqual([]);
});

test("the reset page is in Turkish", async ({ page }) => {
	const problems = await watch(page);
	await page.goto("/forgot-password", { waitUntil: "networkidle" });
	await expect(page.locator("main")).toHaveAttribute("lang", "tr");
	await expect(page.getByRole("heading", { name: "Parolanızı sıfırlayın" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Sıfırlama bağlantısı gönder" })).toBeVisible();
	await page.getByRole("link", { name: "Girişe dön" }).click();
	await expect(page.getByRole("heading", { name: "Gateweave ID’ye giriş yapın" })).toBeVisible();
	expect(problems).toEqual([]);
});
