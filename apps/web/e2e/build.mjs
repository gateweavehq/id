// Builds the app for the browser tests. It is the normal build, plus ID_E2E, which makes
// vite.config.ts turn email and the always-pass Turnstile pair on. One build serves every test
// server: each learns its own address when it starts (e2e/server.mjs). (Run through Node so the
// variables are set the same way on every platform.)
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const built = spawnSync(
	process.execPath,
	[resolve(root, "node_modules/vite/bin/vite.js"), "build"],
	{
		cwd: root,
		stdio: "inherit",
		env: {
			...process.env,
			ID_E2E: "1",
			ID_E2E_TURNSTILE: process.env.ID_E2E_TURNSTILE ?? "1",
		},
	},
);
process.exit(built.status ?? 1);
