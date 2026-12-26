import { expect, test } from "./base";
import { clientAddressFor, watch } from "./helpers";
import { address, clientAddress, signUp } from "./people";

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
