import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { unstable_readConfig } from "wrangler";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const configPath = fileURLToPath(new URL("../../../wrangler.jsonc", import.meta.url));
const failure = "cloud: secret preflight failed.";

export function checkCloudSecrets({ run, worker, requirements }) {
	try {
		if (worker !== requirements.worker) throw new Error();
		const result = run(["secret", "list", "--env", requirements.environment, "--format", "json"]);
		if (result.status !== 0 || result.error || typeof result.stdout !== "string") {
			throw new Error();
		}
		const records = JSON.parse(result.stdout);
		if (
			!Array.isArray(records) ||
			records.some(
				(record) =>
					!record ||
					typeof record !== "object" ||
					typeof record.name !== "string" ||
					!record.name ||
					typeof record.type !== "string" ||
					!record.type,
			)
		)
			throw new Error();
		const names = new Set(records.map((record) => record.name));
		const missing = requirements.requiredSecrets.filter((name) => !names.has(name));
		return missing.length
			? `${requirements.environment}: missing ${missing.join(", ")}.`
			: `${requirements.environment}: required secrets verified.`;
	} catch {
		throw new Error(failure);
	}
}

function runWrangler(args) {
	const require = createRequire(import.meta.url);
	const manifest = require.resolve("wrangler/package.json");
	const { bin } = require(manifest);
	const cli = join(dirname(manifest), typeof bin === "string" ? bin : bin.wrangler);
	return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8" });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
	try {
		const manifest = JSON.parse(
			readFileSync(new URL("cloud-secrets.json", import.meta.url), "utf8"),
		);
		const config = unstable_readConfig(
			{ config: configPath, env: manifest.environment },
			{ hideWarnings: true },
		);
		const message = checkCloudSecrets({
			worker: config.name,
			requirements: manifest,
			run: runWrangler,
		});
		console.log(message);
		if (message.includes(": missing ")) process.exitCode = 1;
	} catch {
		console.error(failure);
		process.exitCode = 1;
	}
}
