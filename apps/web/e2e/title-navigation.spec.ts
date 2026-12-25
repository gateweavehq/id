import { expect, test } from "./base";
import { clientAddressFor } from "./helpers";
import { clientAddress } from "./people";

// The sign-in page has no title of its own, so it must show the product's name rather than keep
// the page before it's after a move in the browser: a screen reader announces the tab's title as
// the page's name.

test.beforeEach(async ({ context }) => {
	await clientAddressFor(context, clientAddress());
});

test("the sign-in page drops the sign-up page's title", async ({ page }) => {
	await page.goto("/signup", { waitUntil: "networkidle" });
	await expect(page).toHaveTitle("Create your account · Gateweave ID");
	await page.getByRole("link", { name: "Sign in", exact: true }).click();
	await expect(page.getByRole("heading", { name: "Sign in to Gateweave ID" })).toBeVisible();
	await expect(page).toHaveTitle("Gateweave ID");
});

test("the sign-in page drops the password reset page's title", async ({ page }) => {
	await page.goto("/login", { waitUntil: "networkidle" });
	await page.getByRole("link", { name: "Forgot password?" }).click();
	await expect(page).toHaveTitle("Reset your password · Gateweave ID");
	await page.getByRole("link", { name: "Back to sign in" }).click();
	await expect(page.getByRole("heading", { name: "Sign in to Gateweave ID" })).toBeVisible();
	await expect(page).toHaveTitle("Gateweave ID");
});
