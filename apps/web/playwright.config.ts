import { defineConfig, devices } from "@playwright/test";
import { READY } from "./e2e/own-servers.ts";
import { E2E_PORT, WORKERS } from "./e2e/ports.ts";

export default defineConfig({
	testDir: "e2e",
	timeout: 60_000,
	expect: { timeout: 10_000 },
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: 0,
	// As many as the machine has room for (e2e/ports.ts). A worker has a server of its own, and its
	// tests share that but never data: each makes its own people.
	workers: WORKERS,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: `http://localhost:${E2E_PORT}`,
		trace: "retain-on-failure",
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	// The tests run against the production build, because the page's policy is only sent there. One
	// command starts every worker's server, all at the same time.
	webServer: {
		command: "node e2e/server.mjs",
		wait: { stdout: READY },
		timeout: 120_000,
		stdout: "pipe",
		stderr: "pipe",
	},
});
