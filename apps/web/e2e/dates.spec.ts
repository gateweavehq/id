import { expect, type Page, test } from "./base";
import { PERSON } from "./fixtures";
import { clientAddressFor, signIn, watch } from "./helpers";
import { address, clientAddress, makeWorkspace, signUp } from "./people";

test.use({ locale: "de-DE", timezoneId: "Asia/Bangkok" });

test("an English page writes its dates in English, at the reader's time", async ({
	page,
	context,
}) => {
	const dayOf = () =>
		new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "Asia/Bangkok" }).format();
	const before = dayOf();
	await clientAddressFor(context, clientAddress());
	const problems = await watch(page);
	await signUp(page, "Ada Lovelace", address("dates"));
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

	const sessions = page.getByRole("region", { name: "Where you are signed in" });
	await expect(sessions.getByRole("listitem")).toContainText(
		// Midnight can pass on the way.
		new RegExp(`Signed in (${before}|${dayOf()}), `),
	);
	await expect(sessions.getByRole("listitem")).toContainText(/\d:\d\d [AP]M/);
	const activity = page.getByRole("region", { name: "Recent activity" });
	await expect(activity.getByRole("listitem").first()).toContainText(/\d:\d\d [AP]M/);
	expect(problems).toEqual([]);
});

/** Makes an invitation, and gives the end the server answered with, written for a reader in `zone`. */
async function endOfInvitation(page: Page, zone: string, button: string, list: string) {
	const email = address("ends");
	const answered = page.waitForResponse(
		async (response) => response.url().includes(list) && (await response.text()).includes(email),
	);
	await page.getByLabel("Their email").fill(email);
	await page.getByRole("button", { name: button, exact: true }).click();
	const body: { invitations: { email: string; expiresAt: string }[] } = await (
		await answered
	).json();
	const invitation = body.invitations.find((one) => one.email === email);
	if (!invitation) throw new Error("The invitation is not on the list");
	const end = new Intl.DateTimeFormat("en-US", {
		dateStyle: "medium",
		timeStyle: "short",
		timeZone: zone,
	}).format(new Date(invitation.expiresAt));
	const row = page
		.getByRole("list", { name: "Open invitations" })
		.getByRole("listitem")
		.filter({ hasText: email });
	return { row, end };
}

// An invitation ends at an hour of its last day, so a day alone promises more than there is.
for (const zone of ["America/Los_Angeles", "Pacific/Auckland"]) {
	test.describe(`in ${zone}`, () => {
		test.use({ timezoneId: zone });

		test("a workspace invitation's end names its hour", async ({ page, context }) => {
			await clientAddressFor(context, clientAddress());
			const problems = await watch(page);
			await signUp(page, "Ada", address("workspace-end"));
			await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
			await makeWorkspace(page, "Ends");
			const { row, end } = await endOfInvitation(
				page,
				zone,
				"Send invitation",
				"/api/auth/workspaces/get",
			);
			await expect(row).toContainText(`until ${end}`);
			expect(problems).toEqual([]);
		});

		test("a server invitation's end names its hour", async ({ page, context }) => {
			await clientAddressFor(context, clientAddress());
			const problems = await watch(page);
			await signIn(page, PERSON.email, PERSON.password);
			await page.goto("/server", { waitUntil: "networkidle" });
			const { row, end } = await endOfInvitation(page, zone, "Invite", "/api/auth/deployment/get");
			await expect(row).toContainText(`Until ${end}`);
			expect(problems).toEqual([]);
		});
	});
}
