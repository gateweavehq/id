import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NoRecoveryCode } from "#/components/no-recovery-code";
import { RouteError } from "#/components/route-error";
import { Translated } from "#/components/translated";
import { sayFailure, workspaceFailure } from "#/lib/workspace";
import en from "../../messages/en.json";
import tr from "../../messages/tr.json";

const words = Object.fromEntries(
	Object.entries(en).map(([key, english]) => [english, (tr as Record<string, string>)[key]]),
) as Record<string, string>;

/** A page that failed to load, under a root that loaded the visit's language. */
async function failedPage(
	locale: string,
	said: Record<string, string>,
	message = "no",
	legal?: { notice?: string },
) {
	const root = createRootRoute({ loader: () => ({ copy: { locale, words: said }, legal }) });
	const page = createRoute({
		getParentRoute: () => root,
		path: "/",
		loader: () => {
			throw new Error(message);
		},
		errorComponent: RouteError,
		component: () => null,
	});
	const router = createRouter({
		routeTree: root.addChildren([page]),
		history: createMemoryHistory({ initialEntries: ["/"] }),
		isServer: true,
	});
	await router.load();
	return renderToStaticMarkup(<RouterProvider router={router} />);
}

describe("a page that failed to load", () => {
	it("says so in the visit's language", async () => {
		const html = await failedPage("tr", words);
		expect(html).toContain(tr.login_failed);
		expect(html).toContain(tr.failed_load);
		expect(html).not.toContain("Something went wrong");
	});

	it("opened before a release asks, in the visit's language, for a reload instead of a retry (WEB-366)", async () => {
		const html = await failedPage("tr", words, "Server function info not found");
		expect(html).toContain(tr.failed_new_title);
		expect(html).toContain(tr.failed_new_reload);
		expect(html).not.toContain(tr.failed_load);
		const english = await failedPage("en", {}, "Server function info not found");
		expect(english).toContain("Reload the page");
		expect(english).not.toContain("Try again");
	});

	it("is unchanged in English", async () => {
		const html = await failedPage("en", {});
		expect(html).toContain("Something went wrong");
		expect(html).toContain("This page could not be loaded.");
	});
});

describe("what the server refuses", () => {
	const inTurkish = (english: string, values: Record<string, string | number> = {}) =>
		(words[english] ?? english).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));

	it.each([
		"Sign-up is closed on this server, and making the person who runs it an admin here would let this workspace invite people again. Ask them to open sign-up first.",
		"That redirect URI is too long.",
		"Enter where the app sends people back to.",
		"An app can have at most 5 redirect URIs.",
		"Keep the note to 200 characters.",
		"That is on the list already.",
		"That is not on the list.",
		"That address already has an account here.",
		"That address has no account here.",
		"That is your own account. You can change your password on your account page.",
		"Enter an email address, or a domain such as @example.com.",
		"Enter an email address.",
	])("is said in Turkish: %s", (message) => {
		expect(sayFailure(message, inTurkish)).not.toBe(message);
		expect(sayFailure(message)).toBe(message);
	});

	it("keeps the size of the list, written as the language writes it", () => {
		const message = workspaceFailure({
			code: "THE_LIST_IS_FULL",
			message:
				"The list holds 5,000 entries. Remove some, or add a domain in place of its addresses.",
		});
		expect(sayFailure(message, inTurkish)).toContain("5.000");
	});
});

describe("where whoever runs this server can be reached", () => {
	const notice = "https://example.org/legal-notice";

	/** The paragraph for somebody with neither their app nor a recovery code, under a root with `legal`. */
	async function noCodeLeft(
		locale: string,
		said: Record<string, string>,
		legal?: { notice?: string },
	) {
		const root = createRootRoute({
			loader: () => ({ copy: { locale, words: said }, legal }),
			component: () => (
				<Translated copy={{ locale, words: said }}>
					<NoRecoveryCode />
				</Translated>
			),
		});
		const router = createRouter({
			routeTree: root,
			history: createMemoryHistory({ initialEntries: ["/"] }),
			isServer: true,
		});
		await router.load();
		return renderToStaticMarkup(<RouterProvider router={router} />);
	}

	it("is named on a page that could not be loaded, as a link, in the visit's language", async () => {
		const english = await failedPage("en", {}, "no", { notice });
		expect(english).toContain("Whoever runs this server can be reached through their");
		expect(english).toContain(`href="${notice}"`);
		const turkish = await failedPage("tr", words, "no", { notice });
		expect(turkish).toContain(`href="${notice}"`);
		expect(turkish).toContain(tr.legal_notice);
		expect(turkish).not.toContain("can be reached");
	});

	it("is not named where the server has no legal notice, as before", async () => {
		expect(await failedPage("en", {})).not.toContain("can be reached");
	});

	it("tells somebody without a recovery code that a person has to check, and where to write", async () => {
		const english = await noCodeLeft("en", {}, { notice });
		expect(english).toContain("once a person there has checked that it is you");
		expect(english).toContain(`href="${notice}"`);
		const turkish = await noCodeLeft("tr", words, { notice });
		expect(turkish).toContain(`href="${notice}"`);
		expect(turkish).not.toContain("once a person there");
		expect(await noCodeLeft("en", {})).not.toContain("once a person there");
	});
});
