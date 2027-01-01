import { addAuthenticator, addPasskey, withoutTheOfferInTheEmailField } from "./authenticator";
import { expect, type Page, test } from "./base";
import { PERSON } from "./fixtures";
import { clientAddressFor, signIn } from "./helpers";
import {
	address,
	askAgain,
	clientAddress,
	makeWorkspace,
	signUp,
	signUpWithNoPassword,
} from "./people";

// What a page says when the server did less than it was asked, or could not be reached. Each answer
// is made here; the rules behind them are in the tests under test/ and src/server/.

test.beforeEach(async ({ context }) => {
	await clientAddressFor(context, clientAddress());
});

const NOT_SENT = "The request could not be sent. Check your connection and try again.";

/** Requests to these paths fail before the server can answer. */
const lose = (page: Page, path: string) =>
	page.route(`**/api/auth/${path}`, (route) => route.abort());

const twoFactor = (page: Page) => page.getByRole("region", { name: "Two-factor sign-in" });

test("asking for a code does not promise one that may not be sent", async ({ page }) => {
	await page.goto("/signup", { waitUntil: "networkidle" });
	await page.getByLabel("Name").fill("Code Asker");
	await page.getByLabel("Email").fill(address("asker"));
	await page.getByRole("button", { name: "Send me a code" }).click();
	await expect(page.getByText("If a code can be sent to")).toBeVisible();
	await page.getByRole("button", { name: "Send another code" }).click();
	await expect(page.getByRole("status")).toHaveText(
		"If another code can be sent, it is on its way. If none comes, use the last one or wait an hour.",
	);
});

test("asking for a reset link does not promise one that may not be sent", async ({ page }) => {
	await page.goto("/forgot-password", { waitUntil: "networkidle" });
	await page.getByLabel("Email").fill(address("forgetful"));
	await page.getByRole("button", { name: "Send reset link" }).click();
	await expect(page.getByText("If none comes, use the last one or wait an hour.")).toBeVisible();
});

test("someone with a passkey is not offered what a password session cannot do", async ({
	page,
}) => {
	await withoutTheOfferInTheEmailField(page);
	await addAuthenticator(page);
	await signUp(page, "Passkey Holder", address("holder"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await addPasskey(page);
	await page.reload({ waitUntil: "networkidle" });

	const section = twoFactor(page);
	await expect(
		section.getByText("Sign in with your passkey first, then turn on two-factor sign-in."),
	).toBeVisible();
	await expect(section.getByRole("button", { name: "Turn on" })).toHaveCount(0);

	// Past the limit a right passkey is refused too, so the page gives the server's reason.
	await page.route("**/api/auth/account/confirm-factor/passkey-options", (route) =>
		route.fulfill({
			status: 429,
			json: { message: "Too many tries lately. Try again later, or sign in again instead." },
		}),
	);
	await section.getByRole("button", { name: "Use a passkey" }).click();
	await expect(section.getByRole("alert")).toHaveText(
		"Too many tries lately. Try again later, or sign in again instead.",
	);
});

test("an invitation that is not there may have been answered", async ({ page }) => {
	await signUp(page, "Invited Twice", address("twice"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await page.goto("/invitations/not-there", { waitUntil: "networkidle" });
	await expect(page.getByText("or you have already answered it")).toBeVisible();
});

test("a lost connection is said when choosing a new password", async ({ page }) => {
	await lose(page, "reset-password*");
	await page.goto("/reset-password#some-token", { waitUntil: "networkidle" });
	await page.getByLabel("New password").fill("a-long-password-for-tests");
	await page.getByLabel("Repeat it").fill("a-long-password-for-tests");
	const change = page.getByRole("button", { name: "Change password" });
	await change.click();
	await expect(page.getByRole("alert")).toHaveText(NOT_SENT);
	await expect(change).toBeEnabled();
});

test("a lost connection is said when an invitation is read", async ({ page }) => {
	await lose(page, "deployment/invitations/read");
	await page.goto("/join#some-token");
	await expect(page.getByRole("alert")).toHaveText(NOT_SENT);
});

test("a lost connection is said on the way on to an app", async ({ page }) => {
	await signUpWithNoPassword(page, "On Their Way", address("on-the-way"));
	await lose(page, "oauth2/continue");
	// With a password to choose, the page carries on once it is chosen.
	await page.goto("/welcome?sig=made-up", { waitUntil: "networkidle" });
	await page.getByLabel("Password", { exact: true }).fill("a-long-password-for-tests");
	await page.getByLabel("Repeat it").fill("a-long-password-for-tests");
	await page.getByRole("button", { name: "Continue" }).click();
	await expect(page.getByRole("alert")).toHaveText(NOT_SENT);
	// Trying again only goes on: the password is not sent a second time.
	await lose(page, "account/first-password");
	const again = page.waitForRequest("**/api/auth/oauth2/continue");
	await page.getByRole("button", { name: "Continue" }).click();
	await again;
	// With nothing left to do there, it carries on by itself.
	await page.reload();
	await expect(page.getByRole("heading", { name: "Signing you in" })).toBeVisible();
	await expect(page.getByRole("alert")).toHaveText(NOT_SENT);
});

test("the owner is told what did not happen on the server page", async ({ page }) => {
	await signIn(page, PERSON.email, PERSON.password);
	await page.goto("/server", { waitUntil: "networkidle" });
	const invite = page.getByRole("button", { name: "Invite", exact: true });
	const create = "**/api/auth/deployment/invitations/create";

	// The invitation is made and its email is not. The server's side is in src/server/auth.
	await page.route(create, (route) => route.fulfill({ json: { id: "made", sent: false } }));
	await page.getByLabel("Their email").fill(address("unsent"));
	await invite.click();
	await expect(page.getByRole("alert")).toHaveText("Invited, but the email could not be sent.");
	await expect(page.getByText("is on its way")).toHaveCount(0);

	await page.unroute(create);
	await lose(page, "deployment/invitations/create");
	await page.getByLabel("Their email").fill(address("lost"));
	await invite.click();
	await expect(page.getByRole("alert")).toContainText("the invitation may exist already");
	await expect(invite).toBeEnabled();

	await lose(page, "deployment/get");
	await page.reload();
	await expect(page.getByRole("alert")).toHaveText(NOT_SENT);
});

test("an admin is told what open invitations can still do", async ({ page }) => {
	await signUp(page, "Closed Out", address("closed-out"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await makeWorkspace(page, "Shut Door");
	await page.route("**/api/auth/workspaces/get*", async (route) => {
		const response = await route.fetch();
		const invitations = [
			{ id: "open", email: "waiting@example.com", role: "member", expiresAt: "2030-01-01" },
		];
		await route.fulfill({
			response,
			json: { ...(await response.json()), mayInvite: false, invitations },
		});
	});
	await askAgain(page, "Shut Doors");
	await expect(
		page.getByText(
			"Its open invitations no longer allow a new account. People who have one can still join.",
		),
	).toBeVisible();
});

test("the password length is said before the button is pressed", async ({ page }) => {
	await signUpWithNoPassword(page, "Short Password", address("short"));
	await expect(page.getByLabel("Password", { exact: true })).toHaveAccessibleDescription(
		"At least 8 characters.",
	);
});

test("giving another address keeps the name", async ({ page }) => {
	await page.goto("/signup", { waitUntil: "networkidle" });
	await page.getByLabel("Name").fill("Wrong Address");
	await page.getByLabel("Email").fill(address("wrong"));
	await page.getByRole("button", { name: "Send me a code" }).click();
	await page.getByRole("button", { name: "Use another address" }).click();
	await expect(page.getByLabel("Name")).toHaveValue("Wrong Address");
});

test("a manager is told why a workspace has no apps", async ({ page }) => {
	await signUp(page, "Apps Off", address("apps-off"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	// This server has apps on, so the answer is changed to that of one that does not.
	await page.route("**/api/auth/workspaces/get*", async (route) => {
		const response = await route.fetch();
		await route.fulfill({ response, json: { ...(await response.json()), appsEnabled: false } });
	});
	await makeWorkspace(page, "No Apps Yet");
	await askAgain(page, "No Apps Here");
	await expect(page.getByRole("region", { name: "Apps" })).toContainText(
		"Apps are off on this server.",
	);
});
