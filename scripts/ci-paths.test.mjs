import assert from "node:assert/strict";
import { test } from "node:test";
import { jobsFor } from "./ci-paths.mjs";

test("notes and editor settings outside the tested folders run neither job", () => {
	assert.deepEqual(jobsFor(["README.md", ".vscode/settings.json", ".devin/blueprint.yaml"]), {
		code: false,
		e2e: false,
		complete: true,
	});
});

test("documentation and GitHub settings run the repository checks but not the browser job", () => {
	for (const path of [
		"docs/self-hosting.md",
		"docs/quickstart.md",
		".github/dependabot.yml",
		".github/workflows/deploy.yml",
	]) {
		assert.deepEqual(jobsFor([path]), { code: true, e2e: false, complete: true }, path);
	}
});

test("the conformance suite and scan settings run neither CI job", () => {
	assert.deepEqual(jobsFor([".gitleaks.toml", "apps/web/conformance/run.mjs"]), {
		code: false,
		e2e: false,
		complete: true,
	});
	assert.deepEqual(jobsFor([".github/workflows/ci.yml"]), {
		code: true,
		e2e: true,
		complete: true,
	});
	assert.deepEqual(jobsFor(["scripts/ci-paths.mjs"]), { code: true, e2e: true, complete: true });
});

test("unit-test, script and environment-template changes do not run browser tests", () => {
	for (const path of [
		"apps/web/test/app-shell.test.ts",
		"apps/web/src/lib/dates.test.ts",
		"apps/web/scripts/dev-secrets.test.ts",
		"packages/scan/test/traffic.test.ts",
		"scripts/update-copy.mjs",
		".env.schema",
		".dev.vars.example",
	]) {
		assert.deepEqual(jobsFor([path]), { code: true, e2e: false, complete: true }, path);
	}
});

test("application, end-to-end, dependency and unknown paths run both jobs", () => {
	for (const path of [
		"apps/web/scripts/dev-secrets.ts",
		"apps/web/scripts/cloud-secrets.json",
		"apps/web/src/routes/index.tsx",
		"apps/web/e2e/app.spec.ts",
		"apps/web/e2e/server.mjs",
		"package.json",
		"bun.lock",
		"bunfig.toml",
		"wrangler.jsonc",
		"patches/better-auth.patch",
		"made-up-directory/file.txt",
	]) {
		assert.deepEqual(jobsFor([path]), { code: true, e2e: true, complete: true }, path);
	}
});

test("one affecting path is enough, and an empty list fails closed", () => {
	assert.deepEqual(jobsFor(["README.md", "apps/web/test/app.test.ts"]), {
		code: true,
		e2e: false,
		complete: true,
	});
	assert.deepEqual(jobsFor([]), { code: true, e2e: true, complete: false });
});
