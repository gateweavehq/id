import { expect, test } from "@playwright/test";
import { TURNSTILE_TEST_TOKEN } from "./helpers";

const captchaFailure = { code: "VERIFICATION_FAILED", message: "Captcha verification failed" };

test.beforeEach(async ({ page }) => {
	await page.route(
		"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
		(route) =>
			route.fulfill({
				contentType: "application/javascript",
				body: `window.turnstile = {
				render(_container, options) {
					options.callback(${JSON.stringify(TURNSTILE_TEST_TOKEN)});
					return "widget-for-browser-tests";
				},
				remove() {},
			};`,
			}),
	);
});

test("password reset explains a refused bot check", async ({ page }) => {
	const reset = "**/api/auth/request-password-reset";
	await page.route(reset, (route) => route.fulfill({ status: 403, json: captchaFailure }));
	await page.goto("/forgot-password");
	await page.getByLabel("Email").fill("nobody@example.com");
	const [response] = await Promise.all([
		page.waitForResponse(reset),
		page.getByRole("button", { name: "Send reset link" }).click(),
	]);
	expect(response.status()).toBe(403);
	await expect(page.getByRole("alert")).toHaveText(
		"We could not check that this is a person. Reload the page and try again.",
	);
});

test("password sign-in sends the widget response", async ({ page }) => {
	const signIn = "**/api/auth/sign-in/email";
	await page.route(signIn, (route) => route.fulfill({ status: 403, json: captchaFailure }));
	await page.goto("/login");
	await page.getByLabel("Email").fill("nobody@example.com");
	await page.getByLabel("Password", { exact: true }).fill("not-the-password");
	const [submitted] = await Promise.all([
		page.waitForRequest(signIn),
		page.getByRole("button", { name: "Sign in" }).click(),
	]);
	expect(await submitted.headerValue("x-captcha-response")).toBe(TURNSTILE_TEST_TOKEN);
});
