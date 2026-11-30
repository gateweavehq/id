// Builds ID and deploys it to Cloudflare, with the D1 migrations applied before the new code
// goes live, so it never meets an old schema. The one exception is the very first deploy from
// the command line: the database does not exist until `wrangler deploy` creates it, so there the
// migrations follow. (The "Deploy to Cloudflare" button creates the database beforehand.)
//
// A first deploy also needs BETTER_AUTH_SECRET, which Wrangler only accepts for a new Worker as a
// file. Unless the button has set one, a random secret is generated for it and never shown.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { unstable_readConfig } from "wrangler";

const require = createRequire(import.meta.url);
/**
 * Loads the TypeScript smoke helper on every supported Node 22. Node only strips types itself from
 * 22.18, so the deploy compiles this one dependency-free helper into a temporary directory under
 * apps/web, where the emitted file keeps the same relative path to src/lib as the source has.
 */
async function loadTurnstileSmoke() {
	const appRoot = fileURLToPath(new URL("..", import.meta.url));
	const outputRoot = mkdtempSync(join(appRoot, ".deploy-smoke-"));
	try {
		run("typescript", "tsc", [
			fileURLToPath(new URL("turnstile-smoke.ts", import.meta.url)),
			"--ignoreConfig",
			"--module",
			"es2022",
			"--target",
			"es2022",
			"--moduleResolution",
			"bundler",
			"--types",
			"node",
			"--outDir",
			outputRoot,
			"--skipLibCheck",
			"--noEmitOnError",
		]);
		return await import(pathToFileURL(join(outputRoot, "turnstile-smoke.js")));
	} finally {
		rmSync(outputRoot, { recursive: true, force: true });
	}
}

const { assertNoConfiguredTestKeys, smokeProductionTurnstile } = await loadTurnstileSmoke();

// Wrangler runs from the repository root: wrangler.jsonc is there, and so is the build's pointer
// to its output (see rootDeployConfig in vite.config.ts), which Wrangler only follows from there.
const root = fileURLToPath(new URL("../../..", import.meta.url));

/** The script behind a package's command-line tool. */
function tool(pkg, bin) {
	const manifest = require.resolve(`${pkg}/package.json`);
	const { bin: bins } = require(manifest);
	return join(dirname(manifest), typeof bins === "string" ? bins : bins[bin]);
}

/** Runs a package's command-line tool with this Node, as a package script would. */
function run(pkg, bin, args, cwd) {
	execFileSync(process.execPath, [tool(pkg, bin), ...args], { cwd, stdio: "inherit" });
}

const wrangler = (args) => run("wrangler", "wrangler", args, root);

/** Runs Wrangler and returns what it prints, or throws with what it printed on failure. */
function ask(args) {
	const result = spawnSync(process.execPath, [tool("wrangler", "wrangler"), ...args], {
		cwd: root,
		encoding: "utf8",
	});
	if (result.status === 0) return result.stdout;
	const error = new Error(`wrangler ${args.join(" ")} failed:\n${result.stderr}`);
	error.stderr = result.stderr;
	throw error;
}

function databaseExists() {
	const config = unstable_readConfig({ config: join(root, "wrangler.jsonc") });
	const database = config.d1_databases.find(({ binding }) => binding === "DB");
	if (!database) throw new Error('wrangler.jsonc has no D1 database bound as "DB"');
	if (database.database_id) return true;
	const listed = JSON.parse(ask(["d1", "list", "--json"]));
	return listed.some(({ name }) => name === database.database_name);
}

function workerExists() {
	try {
		ask(["secret", "list", "--format", "json"]);
		return true;
	} catch (error) {
		// Anything else, such as a network error, stops the deploy rather than replace a secret.
		if (/Worker ".+" not found/.test(error.stderr ?? "")) return false;
		throw error;
	}
}

const migrate = () => wrangler(["d1", "migrations", "apply", "DB", "--remote"]);

const production = process.env.CLOUDFLARE_ENV === "cloud";
const deployConfig = unstable_readConfig(
	{ config: join(root, "wrangler.jsonc"), env: production ? "cloud" : undefined },
	{ hideWarnings: true },
);
if (production) {
	// Check each source separately: a real value in one must never hide a published test key in
	// the other, and either value pasted into the wrong binding is still a published test key.
	assertNoConfiguredTestKeys({
		TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
		TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
	});
	assertNoConfiguredTestKeys(
		Object.fromEntries(
			Object.entries(deployConfig.vars ?? {}).filter(
				([name, value]) =>
					(name.endsWith("SITE_KEY") || name.endsWith("SECRET_KEY")) && typeof value === "string",
			),
		),
	);
	process.env.VITE_ID_BUILD_ID = randomBytes(12).toString("hex");
}

run("vite", "vite", ["build"]);
const exists = databaseExists();
if (exists) migrate();
if (workerExists()) {
	wrangler(["deploy"]);
} else {
	const directory = mkdtempSync(join(tmpdir(), "id-deploy-"));
	const secrets = join(directory, "secrets.json");
	try {
		const secret = randomBytes(32).toString("base64");
		writeFileSync(secrets, JSON.stringify({ BETTER_AUTH_SECRET: secret }), { mode: 0o600 });
		wrangler(["deploy", "--secrets-file", secrets]);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}
if (!exists) migrate();
if (production) {
	// Worker secrets are write-only, so the Worker's own startup refusal is part of this check:
	// a test secret makes the page fail before this smoke looks at the sitekey it serves.
	const route = deployConfig.routes?.find(({ custom_domain }) => custom_domain);
	if (!route) throw new Error("Production has no custom domain for the Turnstile smoke test");
	await smokeProductionTurnstile(`https://${route.pattern}`, fetch, 12, {
		expectedBuild: process.env.VITE_ID_BUILD_ID,
	});
	console.log("Production sign-up serves a real Turnstile site key.");
}
