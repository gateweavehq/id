import { expect, test } from "./base";
import { PERSON } from "./fixtures";
import { clientAddressFor, signIn, watch } from "./helpers";
import { address, clientAddress } from "./people";

// The owner's list of who may make an account while sign-up is closed. What the server holds to is in
// test/deployment.test.ts; sign-up stays open here, as in deployment.spec.ts, so only the page is tried.

test.beforeEach(async ({ context }) => {
	await clientAddressFor(context, clientAddress());
});

test("the owner adds, finds and removes entries on the list", async ({ page }) => {
	const problems = await watch(page);
	await signIn(page, PERSON.email, PERSON.password);
	await page.goto("/server", { waitUntil: "networkidle" });
	await expect(page.getByRole("heading", { name: "Who is on the list" })).toBeVisible();

	const listed = address("listed");
	const domain = `@${crypto.randomUUID().slice(0, 8)}.example.org`;
	await page.getByLabel("Address or @domain").fill(listed.toUpperCase());
	await page.getByLabel("Note, if you like").fill("from the waitlist");
	await page.getByRole("button", { name: "Add to the list" }).click();
	await expect(page.getByRole("status").filter({ hasText: "is on the list." })).toContainText(
		listed,
	);
	await page.getByLabel("Address or @domain").fill(domain);
	await page.getByRole("button", { name: "Add to the list" }).click();

	const list = page.getByRole("list", { name: "The list" });
	await expect(list).toContainText(listed);
	await expect(list).toContainText("from the waitlist");
	await expect(list).toContainText("No account yet");
	await expect(list).toContainText("No account at this domain yet");

	await page.getByLabel("Search the list").fill("waitlist");
	await expect(list.getByRole("listitem")).toHaveCount(1);
	await expect(list).toContainText(listed);
	await page.getByLabel("Search the list").fill("");

	// Words that are not an address are refused in words, and add nothing.
	await page.getByLabel("Address or @domain").fill("everyone");
	await page.getByRole("button", { name: "Add to the list" }).click();
	await expect(page.getByRole("alert")).toContainText("Enter an email address");

	await page.getByRole("button", { name: `Remove ${listed} from the list` }).click();
	await expect(page.getByText(listed)).toHaveCount(0);
	await page.getByRole("button", { name: `Remove ${domain} from the list` }).click();
	// Only its own entry: the other test of this file may have one on the list at the same time.
	await expect(page.getByText(domain, { exact: true })).toHaveCount(0);
	expect(problems).toEqual([]);
});

test("a list request that cannot be sent says so, and leaves the buttons working", async ({
	page,
}) => {
	const notSent = "The request could not be sent. Check your connection and try again.";
	await signIn(page, PERSON.email, PERSON.password);
	await page.goto("/server", { waitUntil: "networkidle" });
	const entry = page.getByLabel("Address or @domain");
	const add = page.getByRole("button", { name: "Add to the list" });
	const listed = address("unsent");

	await page.route("**/api/auth/deployment/allow/add", (route) => route.abort(), { times: 1 });
	await entry.fill(listed);
	await add.click();
	await expect(page.getByRole("alert")).toHaveText(notSent);
	await expect(add).toBeEnabled();
	await expect(entry).toHaveValue(listed);
	await add.click();
	const remove = page.getByRole("button", { name: `Remove ${listed} from the list` });
	await expect(remove).toBeVisible();

	await page.route("**/api/auth/deployment/allow/remove", (route) => route.abort(), { times: 1 });
	await remove.click();
	await expect(page.getByRole("alert")).toHaveText(notSent);
	await remove.click();
	await expect(page.getByText(listed)).toHaveCount(0);

	await page.route("**/api/auth/deployment/allow/list**", (route) => route.abort());
	await page.reload();
	await expect(page.getByRole("alert")).toHaveText(notSent);
});
