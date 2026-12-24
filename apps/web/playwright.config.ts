import { defineConfig, devices } from "@playwright/test";
import { E2E_PORT } from "./e2e/ports";

// The tests run against the production build, because the page's policy is only sent there.
// ID_E2E_PORT moves them, so two checkouts can run at once.

const PORT = E2E_PORT;

export default defineConfig({
	testDir: "e2e",
	timeout: 60_000,
	expect: { timeout: 10_000 },
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: 0,
	// GitHub's runners for a public repository have four cores, and Playwright would use half of them.
	// Each test makes its own people, so four at once share nothing but the server.
	workers: process.env.CI ? 4 : undefined,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: `http://localhost:${PORT}`,
		trace: "retain-on-failure",
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		command: "node e2e/server.mjs",
		url: `http://localhost:${PORT}/login`,
		reuseExistingServer: false,
		timeout: 120_000,
		stdout: "pipe",
		stderr: "pipe",
	},
});
