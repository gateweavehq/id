import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { clientAddressFor } from "./helpers";
import { address, clientAddress, signUp } from "./people";

// What a person or a screen reader meets on the way in and on their account: the entry pages and
// the account page, scanned for WCAG A and AA violations. Flows are covered by the other specs;
// this one holds the bar that keeps them reachable to everyone.

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.setTimeout(180_000);

test.beforeEach(async ({ context }) => {
	await clientAddressFor(context, clientAddress());
});

async function accessible(page: Page, state: string): Promise<void> {
	const result = await new AxeBuilder({ page }).withTags(tags).analyze();
	expect(result.violations, `${state}: ${JSON.stringify(result.violations, null, 2)}`).toEqual([]);
}

test("the sign-in page meets WCAG A and AA", async ({ page }) => {
	await page.goto("/", { waitUntil: "networkidle" });
	await accessible(page, "sign-in");
});

test("the sign-up pages meet WCAG A and AA", async ({ page }) => {
	await page.goto("/signup", { waitUntil: "networkidle" });
	await accessible(page, "sign-up form");
});

test("the account page meets WCAG A and AA", async ({ page }) => {
	await signUp(page, "A11y Person", address("a11y"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await page.waitForLoadState("networkidle");
	await accessible(page, "account page");
});

test("the password recovery pages meet WCAG A and AA", async ({ page }) => {
	await page.goto("/forgot-password", { waitUntil: "load" });
	await accessible(page, "forgot-password");
	await page.goto("/reset-password", { waitUntil: "load" });
	await accessible(page, "reset-password without a token");
});

test("the workspaces page meets WCAG A and AA", async ({ page }) => {
	await signUp(page, "A11y Workspaces", address("a11y-workspaces"));
	await page.goto("/workspaces", { waitUntil: "load" });
	await accessible(page, "workspaces");
});
