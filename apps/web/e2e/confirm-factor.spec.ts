import { expect, type Page, test } from "@playwright/test";
import { totp } from "../test/totp";
import { signUpWithoutAPassword } from "./authenticator";
import { clientAddressFor, signIn, watch } from "./helpers";
import { E2E_PORT } from "./ports";

// Confirming a second factor in place, on the real pages: a session that showed one factor proves
// one it already has without signing out, and the control that was gated appears in the same
// browser. `test/confirm-factor.test.ts` holds the server's rules; this covers what only a browser
// shows: that the confirmation is rendered where the control would be, and that the page
// afterwards is within its policy.

const PASSWORD = "a-long-password-for-tests";

let clients = 0;

test.beforeEach(async ({ context }, testInfo) => {
	// Sign-ins are limited per address, and tests run side by side.
	await clientAddressFor(context, `192.0.${testInfo.workerIndex + 1}.${++clients}`);
});

/** Makes an account with a password, and lands on the account page. */
async function signUp(page: Page) {
	const email = await signUpWithoutAPassword(page);
	await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
	await page.getByLabel("Repeat it").fill(PASSWORD);
	await page.getByRole("button", { name: "Continue" }).click();
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	return email;
}

const twoFactor = (page: Page) => page.getByRole("region", { name: "Two-factor sign-in" });

test("a one-factor session confirms its authenticator code, and turning off appears", async ({
	page,
	browser,
}) => {
	const problems = await watch(page);
	const email = await signUp(page);

	// Turning two-factor on makes the session it happens in one that showed two factors, so it
	// goes on in a second browser: the first keeps the one-factor sign-in this test is about.
	const other = await browser.newContext({
		baseURL: `http://localhost:${E2E_PORT}`,
	});
	await clientAddressFor(other, `192.0.2.${++clients}`);
	const second = await other.newPage();
	await signIn(second, email, PASSWORD);
	const section = twoFactor(second);
	await section.getByRole("button", { name: "Turn on" }).click();
	await section.getByLabel("Your password").fill(PASSWORD);
	await section.getByRole("button", { name: "Continue" }).click();
	await second.getByText("Can't scan it?").click();
	const key = (await section.getByTestId("two-factor-key").textContent()) ?? "";
	await section.getByLabel("The code your app shows").fill(totp(key));
	await section.getByRole("button", { name: "Turn on" }).click();
	await expect(section.getByRole("status")).toContainText("Two-factor sign-in is on");
	await section.getByRole("button", { name: "I have saved them" }).click();
	await other.close();

	// The first session is still the one-factor sign-in it was: in place of the buttons is the
	// confirmation, and nothing that turns two-factor off.
	await page.reload({ waitUntil: "networkidle" });
	const gated = twoFactor(page);
	await expect(gated.getByRole("button", { name: "Use an authenticator code" })).toBeVisible();
	await expect(gated.getByRole("button", { name: "Turn off" })).toBeHidden();

	await gated.getByRole("button", { name: "Use an authenticator code" }).click();
	await gated.getByLabel("The code your authenticator app shows").fill(totp(key));
	await gated.getByRole("button", { name: "Confirm", exact: true }).click();

	// Confirmed in place, the same browser is offered what the sign-in alone would not open.
	await expect(gated.getByRole("button", { name: "New recovery codes" })).toBeVisible();
	await expect(gated.getByRole("button", { name: "Turn off" })).toBeVisible();
	await expect(gated.getByRole("button", { name: "Use an authenticator code" })).toBeHidden();
	expect(problems).toEqual([]);
});
