import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkProductionTurnstile } from "./check-production-turnstile.mjs";

const listing =
	(...names) =>
	() => ({
		status: 0,
		stdout: JSON.stringify(names.map((name) => ({ name, type: "secret_text" }))),
	});
const check = (run, vars = {}) => checkProductionTurnstile({ run, vars, worker: "gateweave-id" });

test("passes with both keys as secrets", () => {
	const run = listing("TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY");
	assert.equal(check(run), "cloud: required secrets verified.");
});

test("takes the site key from a plain-text variable", () => {
	const vars = { TURNSTILE_SITE_KEY: "0x4AAAAAAB-real" };
	assert.equal(check(listing("TURNSTILE_SECRET_KEY"), vars), "cloud: required secrets verified.");
});

test("names each missing key", () => {
	assert.equal(check(listing()), "cloud: missing TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY.");
	assert.equal(check(listing("TURNSTILE_SITE_KEY")), "cloud: missing TURNSTILE_SECRET_KEY.");
	assert.equal(
		check(listing("TURNSTILE_SECRET_KEY"), { TURNSTILE_SITE_KEY: "" }),
		"cloud: missing TURNSTILE_SITE_KEY.",
	);
});

test("does not take the secret key from a plain-text variable", () => {
	const vars = { TURNSTILE_SECRET_KEY: "in-the-open" };
	assert.equal(check(listing("TURNSTILE_SITE_KEY"), vars), "cloud: missing TURNSTILE_SECRET_KEY.");
});

test("fails when the secrets cannot be listed", () => {
	assert.throws(() => check(() => ({ status: 1, stdout: "" })), /secret preflight failed/);
});

test("the production release runs the check before it deploys", () => {
	const workflow = readFileSync(
		new URL("../.github/workflows/deploy.yml", import.meta.url),
		"utf8",
	);
	const production = workflow.slice(workflow.indexOf("\n  production:"));
	const checked = production.indexOf("node scripts/check-production-turnstile.mjs");
	assert.ok(checked > 0 && checked < production.indexOf("- name: Deploy"));
});
