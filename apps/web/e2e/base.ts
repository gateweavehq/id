import { type Browser, test as base } from "@playwright/test";
import { TURNSTILE_TEST_TOKEN } from "./helpers";

export { expect, type Page } from "@playwright/test";

/** The widget as the app uses it, giving its answer at once. */
const WIDGET = `window.turnstile = {
	render(_container, options) {
		options.callback(${JSON.stringify(TURNSTILE_TEST_TOKEN)});
		return "widget-for-browser-tests";
	},
	remove() {},
};`;

/**
 * Playwright's `test`, with Turnstile's widget answered here in every context. Cloudflare sometimes
 * refuses a CI runner the script, and then nobody can sign in. The page still asks for it at its real
 * address, so the policy counts, and `policy.spec.ts` keeps the real widget.
 */
export const test = base.extend<object, { browser: Browser }>({
	browser: [
		async ({ browser }, use) => {
			const newContext = browser.newContext.bind(browser);
			browser.newContext = async (options) => {
				const context = await newContext(options);
				await context.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) =>
					route.fulfill({ contentType: "application/javascript", body: WIDGET }),
				);
				return context;
			};
			await use(browser);
		},
		{ scope: "worker" },
	],
});
