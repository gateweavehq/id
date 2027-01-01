import { expect, test } from "./base";
import { codeSentSince, watch } from "./helpers";
import { address, newDevice, PASSWORD, signUp } from "./people";

// The Worker tests cover the rules. This covers that the page walks someone through them.

test("changing the address takes the code sent to the new one", async ({ page, baseURL }) => {
	const device = await newDevice(page, baseURL);
	await watch(device);
	const email = address("moving");
	const next = address("moved");
	await signUp(device, "Ada Lovelace", email);
	await expect(device.getByRole("heading", { name: "Your account" })).toBeVisible();
	await device.waitForLoadState("networkidle");
	const details = device.getByRole("region", { name: "Your details" });

	await details.getByRole("button", { name: "Change email address" }).click();
	await details.getByLabel("New email address").fill(next);
	await details.getByLabel("Your password").fill(PASSWORD);
	const since = Date.now() - 1000;
	await details.getByRole("button", { name: "Send a code" }).click();
	// The results' live regions are there before their words: the one that speaks is the one meant.
	await expect(details.getByRole("status").filter({ hasText: next })).toBeVisible();
	await expect(details.getByLabel("Email", { exact: true })).toHaveValue(email);

	await details.getByLabel("Code").fill(await codeSentSince(since, `use ${next} for your`));
	await details.getByRole("button", { name: "Change address" }).click();
	await expect(
		details.getByRole("status").filter({ hasText: "Your address was changed." }),
	).toBeVisible();
	await expect(details.getByLabel("Email", { exact: true })).toHaveValue(next);
});
