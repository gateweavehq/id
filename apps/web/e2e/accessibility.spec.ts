import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { clientAddressFor } from "./helpers";
import { address, clientAddress, signUp } from "./people";

// What a person or a screen reader meets on the way in and on their account: the entry pages and
// the account page. Each scan asserts the exact surface it means first, so a redirect, an error
// or a loading shell can never pass for it. The bar these tests hold is zero automated axe
// violations on the tested states with the WCAG A and AA rule tags below; it is not a blanket
// WCAG conformance claim, which automated scanning cannot make. Flows are covered by the other
// specs.

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.setTimeout(180_000);

test.beforeEach(async ({ context }) => {
	await clientAddressFor(context, clientAddress());
});

async function accessible(page: Page, state: string): Promise<void> {
	const result = await new AxeBuilder({ page }).withTags(tags).analyze();
	expect(result.violations, `${state}: ${JSON.stringify(result.violations, null, 2)}`).toEqual([]);
}

test("the sign-in state scans clean", async ({ page }) => {
	await page.goto("/login", { waitUntil: "networkidle" });
	await expect(page).toHaveURL(/\/login$/);
	await expect(page.getByRole("heading", { name: "Sign in to Gateweave ID" })).toBeVisible();
	await expect(page.getByLabel("Email")).toBeVisible();
	await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
	await accessible(page, "sign-in");
});

test("the sign-up state scans clean", async ({ page }) => {
	await page.goto("/signup", { waitUntil: "networkidle" });
	await expect(page).toHaveURL(/\/signup$/);
	await expect(page.getByLabel("Name")).toBeVisible();
	await expect(page.getByRole("button", { name: "Send me a code" })).toBeVisible();
	await accessible(page, "sign-up form");
});

test("the account page scans clean", async ({ page }) => {
	await signUp(page, "A11y Person", address("a11y"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await page.waitForLoadState("networkidle");
	await expect(page.getByText("A11y Person", { exact: true })).toBeVisible();
	await accessible(page, "account page");
});

test("the password recovery states scan clean", async ({ page }) => {
	await page.goto("/forgot-password", { waitUntil: "load" });
	await expect(page).toHaveURL(/\/forgot-password$/);
	await expect(page.getByLabel("Email")).toBeVisible();
	await accessible(page, "forgot-password");
	await page.goto("/reset-password", { waitUntil: "load" });
	// The invalid child state, after the link's resolution settles: never the loading shell.
	await expect(page.getByText("Reading your link…")).toHaveCount(0);
	await expect(page.getByText("This link no longer works")).toBeVisible();
	await accessible(page, "reset-password without a token");
});

test("the workspaces page scans clean", async ({ page }) => {
	await signUp(page, "A11y Workspaces", address("a11y-workspaces"));
	await page.goto("/workspaces", { waitUntil: "load" });
	await expect(page).toHaveURL(/\/workspaces$/);
	await expect(page.getByRole("heading", { name: "Workspaces", exact: true })).toBeVisible();
	await accessible(page, "workspaces");
});
