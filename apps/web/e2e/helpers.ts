import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { E2E_PORT } from "./ports";

const VIOLATION = "Policy violation:";
const ID_ORIGIN = `http://localhost:${E2E_PORT}`;

/** A token Cloudflare's always-pass test secret accepts; for calls standing in for another service. */
export const TURNSTILE_TEST_TOKEN = "turnstile-token-for-browser-tests";

/**
 * Makes ID see the test's client address. The browser never sends Cloudflare's trusted header:
 * the preview's edge proxy translates this test-only mark into it.
 */
export async function clientAddressFor(context: BrowserContext, address: string) {
	await context.route(
		(url) => url.origin === ID_ORIGIN,
		async (route) => {
			// A browser copies a continuation's custom header through a redirect, so the trusted
			// Cloudflare name must never be set in the browser. The test-only name is harmless if a
			// redirect carries it; the preview's proxy turns it into cf-connecting-ip at ID's edge.
			await route.continue({
				headers: { ...route.request().headers(), "x-gateweave-e2e-client": address },
			});
		},
	);
}

/** Everything the browser refused or that threw on this page, from here on. */
export async function watch(page: Page): Promise<string[]> {
	const problems: string[] = [];
	page.on("pageerror", (error) => problems.push(error.message));
	page.on("console", (message) => {
		if (message.text().startsWith(VIOLATION)) problems.push(message.text());
	});
	await page.addInitScript((prefix) => {
		document.addEventListener("securitypolicyviolation", (event) => {
			console.error(`${prefix} ${event.violatedDirective} blocked ${event.blockedURI}`);
		});
	}, VIOLATION);
	return problems;
}

/** Where the local email binding saves each message, as a file named with a random id. */
const OUTBOX = resolve(import.meta.dirname, "../.wrangler/tmp/email");

/**
 * The code sent to `email` since `since`. The files do not say who a message is for, but what it
 * says does, so tests can wait for their own codes side by side.
 */
export async function codeSentSince(since: number, email: string): Promise<string> {
	for (let attempt = 0; attempt < 100; attempt++) {
		const texts = readdirSync(OUTBOX, { recursive: true, encoding: "utf8" })
			.filter((file) => file.includes("email-text"))
			.map((file) => join(OUTBOX, file))
			.filter((file) => statSync(file).isFile() && statSync(file).mtimeMs >= since)
			.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
			.map((file) => readFileSync(file, "utf8"));
		const code = /\b\d{6}\b/.exec(texts.find((text) => text.includes(email)) ?? "")?.[0];
		if (code) return code;
		await new Promise((done) => setTimeout(done, 100));
	}
	throw new Error(`No code reached ${email}`);
}

/** The link in the invitation sent to `email` since `since`. */
export async function linkSentSince(since: number, email: string): Promise<string> {
	for (let attempt = 0; attempt < 100; attempt++) {
		const texts = readdirSync(OUTBOX, { recursive: true, encoding: "utf8" })
			.filter((file) => file.includes("email-text"))
			.map((file) => join(OUTBOX, file))
			.filter((file) => statSync(file).isFile() && statSync(file).mtimeMs >= since)
			.map((file) => readFileSync(file, "utf8"));
		const invitation = texts.find((text) => text.includes(email) && text.includes("invited you"));
		const link = /https?:\S+/.exec(invitation ?? "")?.[0];
		if (link) return link;
		await new Promise((done) => setTimeout(done, 100));
	}
	throw new Error(`No invitation reached ${email}`);
}

/**
 * The token in a reset email sent since `since`. What it says does not name anyone, so only one test
 * can ask for one.
 */
export async function resetTokenSentSince(since: number): Promise<string> {
	for (let attempt = 0; attempt < 100; attempt++) {
		const texts = readdirSync(OUTBOX, { recursive: true, encoding: "utf8" })
			.filter((file) => file.includes("email-text"))
			.map((file) => join(OUTBOX, file))
			.filter((file) => statSync(file).isFile() && statSync(file).mtimeMs >= since)
			.map((file) => readFileSync(file, "utf8"));
		const token = texts.map((text) => /reset-password\/([^?\s]+)/.exec(text)?.[1]).find(Boolean);
		if (token) return token;
		await new Promise((done) => setTimeout(done, 100));
	}
	throw new Error("No reset email was sent");
}

/** Signs in on the page. It lands on the account page. */
export async function signIn(page: Page, email: string, password: string) {
	await page.goto("/login", { waitUntil: "networkidle" });
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password").fill(password);
	await page.getByRole("button", { name: "Sign in" }).click();
	await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
}
