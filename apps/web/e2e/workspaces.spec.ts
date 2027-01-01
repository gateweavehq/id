import { expect, type Page, test } from "./base";
import { clientAddressFor, codeSentSince, linkSentSince, watch } from "./helpers";
import { address, clientAddress, makeWorkspace, newDevice, PASSWORD, signUp } from "./people";

// A workspace from making it to deleting it, as two people on real pages. The Worker tests cover the
// rules; this covers that the pages keep to them, which only a browser can tell.

test.beforeEach(async ({ context }) => {
	await clientAddressFor(context, clientAddress());
});

test("a workspace request that cannot be sent keeps the name and address for another try", async ({
	page,
}) => {
	const problems = await watch(page);
	await signUp(page, "Ada", address("retry"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await page.goto("/workspaces", { waitUntil: "networkidle" });

	const name = "North Coast Bakery";
	const slug = `retry-${Date.now()}`;
	const workspace = page.getByLabel("Name");
	const workspaceAddress = page.getByLabel("Address");
	const make = page.getByRole("button", { name: "Make workspace" });
	await workspace.fill(name);
	await workspaceAddress.fill(slug);
	await page.route("**/api/auth/organization/create", (route) => route.abort(), { times: 1 });
	await make.click();
	await expect(page.getByRole("alert")).toHaveText(
		"The request could not be sent. Check your connection and try again.",
	);
	await expect(make).toBeEnabled();
	await expect(workspace).toHaveValue(name);
	await expect(workspaceAddress).toHaveValue(slug);

	await make.click();
	await expect(page).toHaveURL(`/workspaces/${slug}`);
	await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
	expect(problems).toEqual([]);
});

test("from making a workspace to someone new joining, working in it and leaving", async ({
	page,
	baseURL,
}) => {
	const problems = await watch(page);
	const adaEmail = address("ada");
	const bobEmail = address("bob");
	const name = `Acme ${Date.now()}`;
	const bob = await newDevice(page, baseURL);
	const bobProblems = await watch(bob);

	await test.step("reach workspaces from the account page", async () => {
		await signUp(page, "Ada", adaEmail);
		await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
		await page.getByRole("link", { name: "Open workspaces" }).click();
		await expect(page.getByRole("heading", { name: "Workspaces", exact: true })).toBeVisible();
		await expect(page.getByText("You are not in a workspace yet")).toBeVisible();
	});

	const workspaceSlug =
		await test.step("make one, with the address following the name", async () => {
			await page.getByLabel("Name").fill("Çay & Kahve");
			await expect(page.getByLabel("Address")).toHaveValue("cay-kahve");
			await page.getByLabel("Name").fill("");
			return makeWorkspace(page, name);
		});

	await test.step("a name with a link is refused on the page", async () => {
		await page.getByLabel("Workspace name").fill("Win at https://evil.test");
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page.getByRole("alert")).toHaveText("A name cannot hold a link.");
		await page.getByLabel("Workspace name").fill(name);
	});

	const link = await test.step("invite an address with no account yet", async () => {
		const since = Date.now() - 1000;
		await page.getByLabel("Their email").fill(bobEmail);
		await page.getByRole("button", { name: "Send invitation" }).click();
		await expect(page.getByText(`${bobEmail} is invited.`)).toBeVisible();
		await expect(page.getByRole("list", { name: "Open invitations" })).toContainText(bobEmail);
		await expect(
			page.getByRole("button", { name: `Copy the link of the invitation to ${bobEmail}` }),
		).toBeVisible();
		return linkSentSince(since, bobEmail);
	});

	await test.step("the link leads through making an account, back to the invitation", async () => {
		await bob.goto(link, { waitUntil: "networkidle" });
		await expect(bob.getByRole("heading", { name: "Sign in to Gateweave ID" })).toBeVisible();
		await expect(bob.getByLabel("Email")).toHaveValue(bobEmail);

		await bob.getByRole("link", { name: "Create an account" }).click();
		await expect(bob.getByRole("heading", { name: "Create your account" })).toBeVisible();
		await expect(bob.getByLabel("Email")).toHaveValue(bobEmail);

		const since = Date.now() - 1000;
		await bob.getByLabel("Name").fill("Bob");
		await bob.getByRole("button", { name: "Send me a code" }).click();
		await expect(bob.getByRole("heading", { name: "Enter the code" })).toBeVisible();
		await bob.getByLabel("Code").fill(await codeSentSince(since, bobEmail));
		await bob.getByRole("button", { name: "Create account" }).click();
		await expect(bob.getByRole("heading", { name: "Choose a password" })).toBeVisible();
		await bob.getByLabel("Password", { exact: true }).fill(PASSWORD);
		await bob.getByLabel("Repeat it").fill(PASSWORD);
		await bob.getByRole("button", { name: "Continue" }).click();

		await expect(bob.getByRole("heading", { name: "You have been invited" })).toBeVisible();
		await expect(bob.getByText(name)).toBeVisible();
		await expect(bob.getByText(adaEmail)).toBeVisible();
	});

	await test.step("joining lists the workspace", async () => {
		const accept = "**/api/auth/organization/accept-invitation";
		await bob.route(accept, (route) => route.abort());
		const join = bob.getByRole("button", { name: "Join workspace" });
		await join.click();
		await expect(bob.getByRole("alert")).toContainText("The request could not be sent");
		await expect(join).toBeEnabled();
		await bob.unroute(accept);
		await join.click();
		await expect(bob.getByRole("heading", { name: "Your workspaces" })).toBeVisible();
		await bob.getByRole("link", { name }).click();
		await expect(bob.getByRole("heading", { name, exact: true })).toBeVisible();
	});

	await test.step("a plain member is shown nothing they cannot do", async () => {
		await expect(bob.getByRole("region", { name: "Members" })).toContainText(adaEmail);
		await expect(bob.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
		await expect(bob.getByRole("combobox")).toHaveCount(0);
		await expect(bob.getByRole("heading", { name: "Invite someone" })).toHaveCount(0);
		await expect(bob.getByRole("heading", { name: "Delete this workspace" })).toHaveCount(0);
		await expect(bob.getByLabel("Workspace name")).toHaveCount(0);
	});

	await test.step("the last owner cannot leave", async () => {
		await page.reload({ waitUntil: "networkidle" });
		await page.getByRole("button", { name: "Leave", exact: true }).click();
		await page.getByRole("button", { name: `Yes, leave ${name}` }).click();
		await expect(page.getByRole("alert")).toContainText("A workspace needs an owner");
	});

	await test.step("an owner makes someone an admin, and they see more", async () => {
		await expect(page.getByRole("region", { name: "Members" })).toContainText(bobEmail);
		// Stepping through the roles with the keyboard gives none until Enter. Windows browsers change a
		// closed select's value at each arrow key; Chromium on Linux doesn't, so the change is made here.
		const role = page.getByLabel("Role of Bob");
		await role.focus();
		await page.keyboard.press("ArrowDown");
		await role.evaluate((select: HTMLSelectElement) => {
			select.value = "admin";
			select.dispatchEvent(new Event("change", { bubbles: true }));
		});
		await page.waitForTimeout(500);
		await bob.reload({ waitUntil: "networkidle" });
		await expect(bob.getByRole("heading", { name: "Invite someone" })).toHaveCount(0);
		await role.press("Enter");
		await expect(page.getByLabel("Role of Bob")).toHaveValue("admin");
		// The picked role shows at once, while it is still being saved.
		await expect(page.getByLabel("Role of Bob")).not.toHaveAttribute("aria-busy");
		await bob.reload({ waitUntil: "networkidle" });
		await expect(bob.getByRole("heading", { name: "Invite someone" })).toBeVisible();
		await expect(bob.getByLabel("Workspace name")).toBeVisible();
		await expect(bob.getByRole("heading", { name: "Delete this workspace" })).toHaveCount(0);
		// An admin has nothing to choose about an owner.
		await expect(bob.getByLabel("Role of Ada")).toHaveCount(0);
		await expect(bob.getByRole("button", { name: "Remove Ada" })).toHaveCount(0);
	});

	await test.step("each sees it in their activity, in their own words", async () => {
		await page.goto("/account", { waitUntil: "networkidle" });
		await expect(
			page.getByRole("region", { name: "Recent activity" }).getByText(`Made Bob admin of ${name}`),
		).toBeVisible();
		await bob.goto("/account", { waitUntil: "networkidle" });
		await expect(
			bob
				.getByRole("region", { name: "Recent activity" })
				.getByText(`Ada made you admin of ${name}`),
		).toBeVisible();
	});

	await test.step("someone who was removed finds what a stranger finds", async () => {
		await page.goto(`/workspaces/${workspaceSlug}`, { waitUntil: "networkidle" });
		await page.getByRole("button", { name: "Remove Bob" }).click();
		// The question takes the button's place, and the focus with it; Keep gives it back.
		await expect(page.getByRole("button", { name: "Keep" })).toBeFocused();
		await page.getByRole("button", { name: "Keep" }).click();
		await expect(page.getByRole("button", { name: "Remove Bob" })).toBeFocused();
		await page.getByRole("button", { name: "Remove Bob" }).click();
		await page.getByRole("button", { name: "Yes, remove Bob" }).click();
		await expect(page.getByRole("region", { name: "Members" })).not.toContainText(bobEmail);
		// The row is gone: the list's heading has the focus, not the page's start.
		await expect(page.getByRole("heading", { name: "Members" })).toBeFocused();
		await bob.goto(`/workspaces/${workspaceSlug}`, { waitUntil: "networkidle" });
		await expect(bob.getByRole("heading", { name: "That workspace is not here" })).toBeVisible();
		await bob.goto("/workspaces/no-such-workspace", { waitUntil: "networkidle" });
		await expect(bob.getByRole("heading", { name: "That workspace is not here" })).toBeVisible();
	});

	await test.step("deleting asks for the name, and then it is gone", async () => {
		await page.goto(`/workspaces/${workspaceSlug}`, { waitUntil: "networkidle" });
		const remove = page.getByRole("button", { name: "Delete workspace" });
		await expect(remove).toBeDisabled();
		await page.getByLabel("Type its name to confirm").fill(`${name} x`);
		await expect(remove).toBeDisabled();
		await page.getByLabel("Type its name to confirm").fill(name);
		await remove.click();
		await expect(page.getByRole("heading", { name: "Your workspaces" })).toBeVisible();
		await expect(page.getByRole("link", { name })).toHaveCount(0);
	});

	expect(problems).toEqual([]);
	expect(bobProblems).toEqual([]);
	await bob.context().close();
});

test("an invitation for someone else says nothing, and says whose account this is", async ({
	page,
	baseURL,
}) => {
	const problems = await watch(page);
	const adaEmail = address("ada");
	const bobEmail = address("bob");
	const name = `Private ${Date.now()}`;
	const carol = await newDevice(page, baseURL);
	const carolEmail = address("carol");

	await signUp(page, "Ada", adaEmail);
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await makeWorkspace(page, name);
	const since = Date.now() - 1000;
	await page.getByLabel("Their email").fill(bobEmail);
	await page.getByRole("button", { name: "Send invitation" }).click();
	await expect(page.getByText(/ is invited\./)).toBeVisible();
	const link = await linkSentSince(since, bobEmail);

	await signUp(carol, "Carol", carolEmail);
	await expect(carol.getByRole("heading", { name: "Your account" })).toBeVisible();
	await carol.goto(link, { waitUntil: "networkidle" });
	await expect(carol.getByRole("heading", { name: "That invitation is not here" })).toBeVisible();
	await expect(carol.getByText(carolEmail)).toBeVisible();
	await expect(carol.getByText(name)).toHaveCount(0);
	await expect(carol.getByText(adaEmail)).toHaveCount(0);
	await expect(carol.getByRole("button", { name: "Join workspace" })).toHaveCount(0);

	await test.step("an owner can withdraw it", async () => {
		await page.getByRole("button", { name: `Withdraw the invitation to ${bobEmail}` }).click();
		await expect(page.getByRole("list", { name: "Open invitations" })).toHaveCount(0);
	});

	expect(problems).toEqual([]);
	await carol.context().close();
});

test("fits a phone, and stays usable with long names", async ({ page }) => {
	const email = address("long");
	await page.setViewportSize({ width: 360, height: 780 });
	await signUp(page, "Someone with a rather long name indeed, as people have", email);
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await makeWorkspace(page, "A workspace with a name as long as it may be, x");

	await page.getByLabel("Their email").fill(address("someone-with-a-long-address"));
	await page.getByRole("button", { name: "Send invitation" }).click();
	await expect(page.getByRole("list", { name: "Open invitations" })).toBeVisible();

	const overflow = () =>
		page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(await overflow()).toBeLessThanOrEqual(0);

	await page.goto("/workspaces", { waitUntil: "networkidle" });
	expect(await overflow()).toBeLessThanOrEqual(0);
});

test("asks a person who is not signed in to sign in, and takes them back", async ({ page }) => {
	const email = address("back");
	await signUp(page, "Back", email);
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	const workspace = await makeWorkspace(page, `Back ${Date.now()}`);
	await page.context().clearCookies();

	await page.goto(`/workspaces/${workspace}`, { waitUntil: "networkidle" });
	await expect(page).toHaveURL(/\/login\?redirect=/);
	await signInWithoutLanding(page, email);
	await expect(page).toHaveURL(new RegExp(`/workspaces/${workspace}$`));
});

async function signInWithoutLanding(page: Page, email: string) {
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password").fill(PASSWORD);
	await page.getByRole("button", { name: "Sign in" }).click();
}

test("says so when the workspace cannot be read again after a change", async ({ page }) => {
	await signUp(page, "Ada", address("reload"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
	await page.goto("/workspaces", { waitUntil: "networkidle" });
	const slug = `reload-${Date.now()}`;
	await page.getByLabel("Name").fill("Reload");
	await page.getByLabel("Address").fill(slug);
	await page.getByRole("button", { name: "Make workspace" }).click();
	await expect(page).toHaveURL(`/workspaces/${slug}`);
	// Read once, before the next read is made to fail.
	await expect(page.getByLabel("Workspace name")).toHaveValue("Reload");

	await page.route("**/api/auth/workspaces/get**", (route) => route.abort());
	await page.getByLabel("Workspace name").fill("Reload again");
	await page.getByRole("region", { name: "Name" }).getByRole("button").click();
	await expect(page.getByRole("alert")).toHaveText("This workspace could not be loaded.");
});
