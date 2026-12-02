import { expect, test } from "@playwright/test";
import { clientAddressFor, codeSentSince, signIn, watch } from "./helpers";

// The whole of a person's account, in one go, on real pages. The Worker tests cover the rules; this
// covers that the pages use them, which only a browser can tell.

const PASSWORD = "a-long-password-for-tests";
const NEW_PASSWORD = "another-long-password";
const ELSEWHERE = "203.0.113.50";

test("a signup sign-in request that cannot go offers another try", async ({ page }) => {
	const problems = await watch(page);
	const since = Date.now() - 1000;
	const email = `offline-${Date.now()}@example.com`;
	await page.goto("/signup", { waitUntil: "networkidle" });
	await page.getByLabel("Name").fill("Ada Lovelace");
	await page.getByLabel("Email").fill(email);
	const sendCode = "**/api/auth/email-otp/send-verification-otp";
	await page.route(sendCode, (route) => route.abort());
	const send = page.getByRole("button", { name: "Send me a code" });
	await send.click();
	await expect(page.getByRole("alert")).toContainText("The request could not be sent");
	await expect(send).toBeEnabled();
	await page.unroute(sendCode);
	await send.click();
	await expect(page.getByRole("heading", { name: "Enter the code" })).toBeVisible();
	await page.getByLabel("Code").fill(await codeSentSince(since, email));

	const signIn = "**/api/auth/sign-in/email-otp";
	await page.route(signIn, (route) => route.abort());
	const button = page.getByRole("button", { name: "Create account" });
	await button.click();
	await expect(page.getByRole("alert")).toContainText("The request could not be sent");
	await expect(button).toBeEnabled();
	await page.unroute(signIn);
	await button.click();
	await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();

	const firstPassword = "**/api/auth/account/first-password";
	await page.route(firstPassword, (route) => route.abort());
	await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
	await page.getByLabel("Repeat it").fill(PASSWORD);
	const choose = page.getByRole("button", { name: "Continue" });
	await choose.click();
	await expect(page.getByRole("alert")).toContainText("The request could not be sent");
	await expect(choose).toBeEnabled();
	await page.unroute(firstPassword);
	await choose.click();
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	expect(problems).toEqual([]);
});

test("from signing up to ending a session elsewhere", async ({ page, browser, baseURL }) => {
	const problems = await watch(page);
	const email = `person-${Date.now()}@example.com`;

	await test.step("sign up with a code, then choose a password", async () => {
		const since = Date.now() - 1000;
		await page.goto("/signup", { waitUntil: "networkidle" });
		await page.getByLabel("Name").fill("Ada Lovelace");
		await page.getByLabel("Email").fill(email);
		await page.getByRole("button", { name: "Send me a code" }).click();
		await expect(page.getByRole("heading", { name: "Enter the code" })).toBeVisible();

		await page.getByLabel("Code").fill(await codeSentSince(since, email));
		await page.getByRole("button", { name: "Create account" }).click();
		await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();

		await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
		await page.getByLabel("Repeat it").fill(PASSWORD);
		await page.getByRole("button", { name: "Continue" }).click();
		await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	});

	await test.step("see what has happened to the account", async () => {
		const activity = page.getByRole("region", { name: "Recent activity" });
		await expect(activity.getByText("Created this account")).toBeVisible();
		await expect(activity.getByText("Signed in with a code sent by email")).toBeVisible();
		await expect(activity.getByText("Added a password")).toBeVisible();
	});

	await test.step("change the name, and it stays", async () => {
		await expect(page.getByLabel("Email")).toHaveValue(email);
		await page.getByLabel("Name").fill("Ada King");
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page.getByText("Saved.")).toBeVisible();
		await page.reload({ waitUntil: "networkidle" });
		await expect(page.getByLabel("Name")).toHaveValue("Ada King");
	});

	const sessions = page.getByRole("region", { name: "Where you are signed in" });
	// Another device is another client. Tests run side by side from one address, and three sign-ins
	// in ten seconds is all it gets, which this test needs for itself.
	const elsewhereContext = await browser.newContext({ baseURL });
	await clientAddressFor(elsewhereContext, ELSEWHERE);
	const elsewhere = await elsewhereContext.newPage();

	await test.step("see another device, and sign it out", async () => {
		await signIn(elsewhere, email, PASSWORD);
		await page.reload({ waitUntil: "networkidle" });
		await expect(sessions.getByRole("listitem")).toHaveCount(2);
		await expect(sessions.getByText("This browser")).toHaveCount(1);
		await expect(sessions.getByText(`from ${ELSEWHERE}`)).toBeVisible();
		// The newest session, and the one that is not this device, is the only one with a button.
		await sessions.getByRole("listitem").getByRole("button", { name: "Sign out" }).click();
		await expect(sessions.getByRole("listitem")).toHaveCount(1);

		await elsewhere.reload();
		await expect(elsewhere).toHaveURL(/\/login/);
	});

	await test.step("a wrong current password changes nothing", async () => {
		await page.getByRole("button", { name: "Change password" }).click();
		await page.getByLabel("Current password").fill("not-the-password");
		await page.getByLabel("New password").fill(NEW_PASSWORD);
		await page.getByLabel("Repeat it").fill(NEW_PASSWORD);
		await page.getByRole("button", { name: "Save password" }).click();
		await expect(page.getByRole("alert")).toBeVisible();
	});

	await test.step("change the password, which signs other devices out", async () => {
		await signIn(elsewhere, email, PASSWORD);
		await page.getByLabel("Current password").fill(PASSWORD);
		await page.getByLabel("New password").fill(NEW_PASSWORD);
		await page.getByLabel("Repeat it").fill(NEW_PASSWORD);
		await page.getByRole("button", { name: "Save password" }).click();
		await expect(page.getByText("Your password is changed")).toBeVisible();

		// This device has a new session now, and the list keeps up.
		await expect(sessions.getByText("This browser")).toHaveCount(1);
		await expect(sessions.getByRole("listitem")).toHaveCount(1);

		await elsewhere.reload();
		await expect(elsewhere).toHaveURL(/\/login/);
		await signIn(elsewhere, email, NEW_PASSWORD);
	});

	await test.step("sign out everywhere, which ends a copy of this browser's cookie too", async () => {
		// Whoever stole this browser's cookie has the same session as this browser.
		const copyContext = await browser.newContext({ baseURL });
		await clientAddressFor(copyContext, "203.0.113.51");
		await copyContext.addCookies(await page.context().cookies());
		const copy = await copyContext.newPage();
		await copy.goto("/account", { waitUntil: "networkidle" });
		await expect(copy.getByRole("heading", { name: "Your account" })).toBeVisible();

		await sessions.getByRole("button", { name: "Sign out of everything", exact: true }).click();
		await sessions.getByRole("button", { name: "Yes, sign out of everything" }).click();
		await expect(
			page.getByRole("heading", { name: "You are signed out everywhere" }),
		).toBeVisible();

		for (const device of [copy, elsewhere]) {
			await device.goto("/account");
			await expect(device).toHaveURL(/\/login/);
		}
		await copyContext.close();

		await page.getByRole("link", { name: "Go to sign-in" }).click();
		await signIn(page, email, NEW_PASSWORD);
		await page.goto("/account", { waitUntil: "networkidle" });
		await expect(sessions.getByRole("listitem")).toHaveCount(1);
		await expect(
			page.getByRole("region", { name: "Recent activity" }).getByText("Signed out everywhere"),
		).toBeVisible();
	});

	await elsewhereContext.close();
	expect(problems).toEqual([]);
});

test("a fresh reset fragment replaces the last link's outcome", async ({ page }) => {
	const posts: unknown[] = [];
	await page.route("**/api/auth/reset-password", async (route) => {
		const body = route.request().postDataJSON();
		posts.push(body);
		if (body.token === "expired-fragment-token") {
			await route.fulfill({
				status: 400,
				contentType: "application/json",
				body: JSON.stringify({ code: "INVALID_TOKEN", message: "Invalid token" }),
			});
			return;
		}
		await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
	});

	await page.goto("/reset-password#expired-fragment-token", { waitUntil: "networkidle" });
	await page.getByLabel("New password", { exact: true }).fill("a-new-password");
	await page.getByLabel("Repeat it").fill("a-new-password");
	await page.getByRole("button", { name: "Change password" }).click();
	await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();

	await page.evaluate(() => {
		window.location.hash = "fresh-fragment-token";
	});
	await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
	// A replacement link starts with empty fields, not the last link's half-filled form.
	await expect(page.getByLabel("New password", { exact: true })).toHaveValue("");
	await expect(page.getByLabel("Repeat it")).toHaveValue("");
	await page.getByLabel("New password", { exact: true }).fill("another-new-password");
	await page.getByLabel("Repeat it").fill("another-new-password");
	await page.getByRole("button", { name: "Change password" }).click();

	await expect.poll(() => posts.length).toBe(2);
	expect(posts[1]).toMatchObject({ token: "fresh-fragment-token" });
	await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();
});

test("the reset form submits the fragment the browser shows at submission time", async ({
	page,
}) => {
	const posts: unknown[] = [];
	await page.route("**/api/auth/reset-password", async (route) => {
		posts.push(route.request().postDataJSON());
		await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
	});

	await page.goto("/reset-password#older-fragment-token", { waitUntil: "networkidle" });
	await page.getByLabel("New password", { exact: true }).fill("a-new-password");
	await page.getByLabel("Repeat it").fill("a-new-password");

	// The fragment moves on and the form is sent in the same task: neither the hashchange
	// listener nor React has run yet, so only a live read can name the new link.
	await page.evaluate(() => {
		window.location.hash = "submitted-fragment-token";
		(document.querySelector("form") as HTMLFormElement | null)?.requestSubmit();
	});

	await expect.poll(() => posts.length).toBe(1);
	expect(posts[0]).toMatchObject({ token: "submitted-fragment-token" });
});

test("a reset submit with no token left keeps the form usable", async ({ page }) => {
	const posts: unknown[] = [];
	await page.route("**/api/auth/reset-password", async (route) => {
		posts.push(route.request().postDataJSON());
		await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
	});

	await page.goto("/reset-password#dropped-fragment-token", { waitUntil: "networkidle" });
	await page.getByLabel("New password", { exact: true }).fill("a-new-password");
	await page.getByLabel("Repeat it").fill("a-new-password");

	// The fragment is dropped without a hashchange, so the page still shows the form, but
	// there is nothing left to submit: no fragment, no query token.
	await page.evaluate(() => {
		window.history.replaceState(null, "", window.location.pathname);
	});
	await page.getByRole("button", { name: "Change password" }).click();

	// Nothing was sent, and the early return left nothing locked.
	await expect(page.getByRole("button", { name: "Change password" })).toBeEnabled();
	await page.waitForTimeout(500);
	expect(posts).toHaveLength(0);
});

test("a reset visit without a token becomes an invalid link", async ({ page }) => {
	await page.goto("/reset-password", { waitUntil: "networkidle" });
	await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
});

test("a reset success for a replaced token does not complete the new link", async ({ page }) => {
	const posts: unknown[] = [];
	let releaseFirst!: () => void;
	const firstAnswered = new Promise<void>((resolve) => {
		releaseFirst = resolve;
	});
	await page.route("**/api/auth/reset-password", async (route) => {
		const body = route.request().postDataJSON();
		posts.push(body);
		if (body.token === "replaced-success-token") await firstAnswered;
		await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
	});

	await page.goto("/reset-password#replaced-success-token", { waitUntil: "networkidle" });
	await page.getByLabel("New password", { exact: true }).fill("a-new-password");
	await page.getByLabel("Repeat it").fill("a-new-password");
	await page.getByRole("button", { name: "Change password" }).click();
	await expect.poll(() => posts.length).toBe(1);

	await page.evaluate(() => {
		window.location.hash = "fresh-fragment-token";
	});
	const firstResponse = page.waitForResponse("**/api/auth/reset-password");
	releaseFirst();
	await firstResponse;

	// The held success belongs to the replaced link; the new link must not inherit it.
	await expect(page.getByRole("heading", { name: "Password changed" })).not.toBeVisible();
	await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
});

test("a reset response for a replaced token does not end the new link", async ({ page }) => {
	const posts: unknown[] = [];
	let releaseFirst!: () => void;
	const firstAnswered = new Promise<void>((resolve) => {
		releaseFirst = resolve;
	});
	await page.route("**/api/auth/reset-password", async (route) => {
		const body = route.request().postDataJSON();
		posts.push(body);
		if (body.token === "replaced-fragment-token") await firstAnswered;
		await route.fulfill(
			body.token === "replaced-fragment-token"
				? {
						status: 400,
						contentType: "application/json",
						body: JSON.stringify({ code: "INVALID_TOKEN", message: "Invalid token" }),
					}
				: { status: 200, contentType: "application/json", body: "{}" },
		);
	});

	await page.goto("/reset-password#replaced-fragment-token", { waitUntil: "networkidle" });
	await page.getByLabel("New password", { exact: true }).fill("a-new-password");
	await page.getByLabel("Repeat it").fill("a-new-password");
	await page.getByRole("button", { name: "Change password" }).click();
	await expect.poll(() => posts.length).toBe(1);

	await page.evaluate(() => {
		window.location.hash = "fresh-fragment-token";
	});
	const firstResponse = page.waitForResponse("**/api/auth/reset-password");
	releaseFirst();
	await firstResponse;

	await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
	await page.getByLabel("New password", { exact: true }).fill("another-new-password");
	await page.getByLabel("Repeat it").fill("another-new-password");
	await page.getByRole("button", { name: "Change password" }).click();

	await expect.poll(() => posts.length).toBe(2);
	expect(posts[1]).toMatchObject({ token: "fresh-fragment-token" });
	await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();
});
