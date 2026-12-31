// Stops a production release before it builds when Turnstile's keys are missing: without both, the
// Worker leaves Turnstile off, and only the smoke test after the deploy would say so. Prints names,
// never values. Published test keys are refused elsewhere: a visible one by deploy.mjs, a secret
// one by the Worker itself, because Cloudflare does not give a secret back.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkCloudSecrets } from "../apps/web/scripts/check-cloud-secrets.mjs";

/** The site key is public, so it may also be a plain-text variable. The secret key may not. */
export function checkProductionTurnstile({ run, worker, vars }) {
	const plainSiteKey = typeof vars?.TURNSTILE_SITE_KEY === "string" && vars.TURNSTILE_SITE_KEY;
	return checkCloudSecrets({
		run,
		worker,
		requirements: {
			worker: "gateweave-id",
			environment: "cloud",
			requiredSecrets: [...(plainSiteKey ? [] : ["TURNSTILE_SITE_KEY"]), "TURNSTILE_SECRET_KEY"],
		},
	});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
	try {
		const root = fileURLToPath(new URL("..", import.meta.url));
		// Wrangler is the app's dependency, not the root's.
		const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
		const { unstable_readConfig } = require("wrangler");
		const manifest = require.resolve("wrangler/package.json");
		const { bin } = require(manifest);
		const cli = join(dirname(manifest), typeof bin === "string" ? bin : bin.wrangler);
		const config = unstable_readConfig(
			{ config: join(root, "wrangler.jsonc"), env: "cloud" },
			{ hideWarnings: true },
		);
		const message = checkProductionTurnstile({
			worker: config.name,
			vars: config.vars,
			run: (args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8" }),
		});
		console.log(message);
		if (message.includes(": missing ")) process.exitCode = 1;
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
