// Builds the app for the browser tests. It is the normal build, plus ID_E2E, which makes
// vite.config.ts turn email and the always-pass Turnstile pair on. (Run through Node so the
// variables are set the same way on every platform.)
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { E2E_PORT } from "./ports.ts";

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
			ID_E2E_URL: process.env.ID_E2E_URL ?? `http://localhost:${E2E_PORT}`,
		},
	},
);
process.exit(built.status ?? 1);
