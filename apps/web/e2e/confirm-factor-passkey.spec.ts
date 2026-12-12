import { expect, test } from "@playwright/test";
import {
	addAuthenticator,
	addPasskey,
	signUpWithoutAPassword,
	withoutTheOfferInTheEmailField,
} from "./authenticator";
import { clientAddressFor, watch } from "./helpers";

// The passkey half of confirming in place, in a real browser: the ceremony is one Chromium's
// virtual authenticator genuinely answers, as a person's own key would — `test/confirm-factor.test.ts`
// cannot observe what an authenticator returns, and a server that refuses real assertions is
// exactly what only this can catch.
let clients = 0;
test.beforeEach(async ({ context }, testInfo) => {
	await clientAddressFor(context, `192.0.${testInfo.workerIndex + 3}.${++clients}`);
});

test("a one-factor session confirms its passkey, and adding one appears", async ({ page }) => {
	const problems = await watch(page);
	await withoutTheOfferInTheEmailField(page);
	await addAuthenticator(page);
	await signUpWithoutAPassword(page);
	await page.goto("/account");
	const passkeys = await addPasskey(page);

	// Signed in with a code sent by email — one factor — the passkey cannot yet be managed here.
	await page.reload();
	const gated = passkeys;
	await expect(gated.getByRole("button", { name: "Add a passkey" })).toBeHidden();
	await expect(gated.getByRole("button", { name: "Use a passkey" })).toBeVisible();

	// Confirm it in place: the browser asks the authenticator, which answers as it truly would.
	await gated.getByRole("button", { name: "Use a passkey" }).click();
	await expect(gated.getByRole("button", { name: "Add a passkey" })).toBeVisible();
	await expect(gated.getByRole("button", { name: "Use a passkey" })).toBeHidden();
	expect(problems).toEqual([]);
});
