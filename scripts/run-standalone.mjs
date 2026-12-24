// Both runtimes must run exactly the same standalone files at the root. The workspaces' Vitest
// suites run from their own packages.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const runtime = process.argv[2];
if (runtime !== "node" && runtime !== "bun") throw new Error("Expected node or bun");

const files = readdirSync(new URL("./", import.meta.url), { recursive: true })
	.filter((name) => /\.test\.mjs$/.test(name))
	.map((name) => `./scripts/${name.replaceAll("\\", "/")}`)
	.sort();
for (const required of [
	"./scripts/check-dependency-audit.test.mjs",
	"./scripts/dependabot-policy.test.mjs",
	"./scripts/dev-vars.test.mjs",
	"./scripts/install-policy.test.mjs",
	"./scripts/repair-lock.test.mjs",
	"./scripts/test-files.test.mjs",
	"./scripts/update-copy.test.mjs",
]) {
	if (!files.includes(required)) throw new Error(`${required} is missing`);
}

const child = spawnSync(
	runtime === "node" ? process.execPath : "bun",
	[runtime === "node" ? "--test" : "test", ...files],
	{ cwd: root, stdio: "inherit" },
);
if (child.error) throw child.error;
process.exitCode = child.status ?? 1;
