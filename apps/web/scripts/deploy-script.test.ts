import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const deploy = readFileSync(fileURLToPath(new URL("deploy.mjs", import.meta.url)), "utf8");

describe("the production deploy script", () => {
	it("does not statically import TypeScript, which Node 22.12 cannot run", () => {
		expect(deploy).not.toMatch(/import\s+[^;]*["']\.\/turnstile-smoke\.ts["']/);
		expect(deploy).toContain("loadTurnstileSmoke");
	});

	it("checks process and configured Turnstile values without one masking the other", () => {
		expect(deploy).not.toContain("...deployConfig.vars");
		expect(deploy).toMatch(/assertNoConfiguredTestKeys\(\{\s*TURNSTILE_SITE_KEY: process\.env/);
		expect(deploy).toMatch(/Object\.entries\(deployConfig\.vars \?\? \{\}\)/);
	});
});
