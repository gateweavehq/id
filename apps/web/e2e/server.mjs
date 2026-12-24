// Starts the built app for the browser tests: `vite preview` on the browser-test port with its own empty local
// database. It runs from Playwright's `webServer`, so it works the same on a laptop and in CI, where
// there is no .dev.vars. Run `vite build` first.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as upstreamRequest } from "node:http";
import { resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import TURNSTILE_TEST_KEYS from "../src/lib/turnstile-test-keys.json" with { type: "json" };
import { appRow, insertStatement, workspaceAppRow } from "../src/server/auth/app-row.ts";
import { APP, PERSON, SLOW_STATE, TWO_FACTOR_PERSON, VERY_SLOW_STATE } from "./fixtures.ts";
import { E2E_PORT, TURNSTILE_STAND_IN_PATH } from "./ports.ts";

const root = resolve(import.meta.dirname, "..");
process.chdir(root);

// Kept apart from `bun run dev` data, and wiped on every start so each run begins empty.
const state = resolve(root, ".wrangler", "e2e-state");
rmSync(state, { recursive: true, force: true });

// Only the secret matters. A preview reads it from beside the built Worker, where a build leaves a
// copy of .dev.vars if there is one, and CI has none. A Worker without it serves nothing, so the tests
// have their own wherever they run. The .dev.vars at the repository root is left alone.
writeFileSync(
	resolve(root, "dist/server/.dev.vars"),
	`BETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\n`,
);

// Run the tools with this Node, not through a shell: Playwright stops the server by killing this
// process, and a shell in between would leave the server running (and Playwright waiting).
function wrangler(...args) {
	const run = spawnSync(
		process.execPath,
		[
			resolve(root, "node_modules/wrangler/bin/wrangler.js"),
			...args,
			"--local",
			"--persist-to",
			state,
		],
		{ stdio: "inherit" },
	);
	if (run.status !== 0) process.exit(run.status ?? 1);
}

wrangler("d1", "migrations", "apply", "DB");

// What the tests cannot make for themselves. Nothing offers registering an app, by design, and a
// person made by signing up would take a code from each test that needs one. The second app has lost
// its name, which the check for who may sign in takes as refusing everyone, so a test can be refused.
const app = appRow({ app: "browser-tests", name: APP.name, redirectUris: [APP.redirectUri] });
const refusing = appRow({ app: "refusing", name: "Refusing", redirectUris: [APP.redirectUri] });
const twoFactorWorkspace = "two-factor-workspace";
const twoFactor = workspaceAppRow({
	workspace: twoFactorWorkspace,
	name: "Two Factor App",
	redirectUris: [APP.redirectUri],
	addedBy: "two-factor-person",
});
const now = Date.now();
const seed = [
	// A new deployment takes accounts by invitation, and each test here makes its own by signing up.
	`UPDATE "deployment" SET sign_up = 'open' WHERE id = 1;`,
	insertStatement(app.row),
	insertStatement({ ...refusing.row, metadata: "{}" }),
	insertStatement(twoFactor.row),
	`INSERT INTO "organization" (id, name, slug, logo, created_at, metadata, require_two_factor)
		VALUES ('${twoFactorWorkspace}', 'Two Factor Workspace', 'two-factor-workspace', NULL, ${now}, NULL, 1);`,
	`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
		VALUES ('seeded-person', '${PERSON.name}', '${PERSON.email}', 1, ${now}, ${now});`,
	`INSERT INTO "account" (id, account_id, provider_id, user_id, password, created_at, updated_at)
		VALUES ('seeded-account', 'seeded-person', 'credential', 'seeded-person',
		'${await hashPassword(PERSON.password)}', ${now}, ${now});`,
	`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
		VALUES ('two-factor-person', '${TWO_FACTOR_PERSON.name}', '${TWO_FACTOR_PERSON.email}', 1, ${now}, ${now});`,
	`INSERT INTO "account" (id, account_id, provider_id, user_id, password, created_at, updated_at)
		VALUES ('two-factor-account', 'two-factor-person', 'credential', 'two-factor-person',
		'${await hashPassword(TWO_FACTOR_PERSON.password)}', ${now}, ${now});`,
	`INSERT INTO "member" (id, organization_id, user_id, role, created_at)
		VALUES ('two-factor-member', '${twoFactorWorkspace}', 'two-factor-person', 'owner', ${now});`,
	// The apps of a conformance run (conformance/run.mjs).
	...(process.env.ID_E2E_SEED ? [readFileSync(process.env.ID_E2E_SEED, "utf8")] : []),
].join("\n");
mkdirSync(state, { recursive: true });
const seedFile = resolve(state, "seed.sql");
writeFileSync(seedFile, seed);
wrangler("d1", "execute", "DB", "--file", seedFile);
writeFileSync(
	resolve(state, "apps.json"),
	JSON.stringify({
		normal: { clientId: app.clientId, clientSecret: app.clientSecret },
		refusing: { clientId: refusing.clientId, clientSecret: refusing.clientSecret },
		twoFactor: { clientId: twoFactor.clientId, clientSecret: twoFactor.clientSecret },
	}),
);

// Stands in for Turnstile's Siteverify, which the build asks instead of Cloudflare (vite.config.ts),
// so a sign-in does not fail when Cloudflare does not answer. It answers as Cloudflare does for its
// published always-pass secret: any token passes. Any other secret is refused, so the stand-in can
// only ever pass what Cloudflare itself would.
function siteverify(request, response) {
	let body = "";
	request.setEncoding("utf8");
	request.on("data", (chunk) => {
		body += chunk;
	});
	request.on("end", () => {
		let asked = {};
		try {
			asked = JSON.parse(body);
		} catch {}
		const passes =
			asked.secret === TURNSTILE_TEST_KEYS.alwaysPass.secretKey &&
			typeof asked.response === "string" &&
			asked.response.length > 0;
		response.setHeader("content-type", "application/json");
		response.end(
			JSON.stringify(
				passes
					? { success: true, hostname: "example.com", "error-codes": [] }
					: { success: false, "error-codes": ["invalid-input-secret"] },
			),
		);
	});
}

createServer((request, response) => {
	if (request.method === "POST" && request.url === TURNSTILE_STAND_IN_PATH) {
		siteverify(request, response);
		return;
	}
	const answer = () => {
		response.setHeader("content-type", "text/html");
		response.end(
			`<h1>Back at the app</h1><p id="cf-connecting-ip">${request.headers["cf-connecting-ip"] ? "present" : "absent"}</p>`,
		);
	};
	const state = new URL(request.url ?? "/", "http://localhost").searchParams.get("state");
	if (state?.startsWith(VERY_SLOW_STATE)) setTimeout(answer, 6000);
	else if (state?.startsWith(SLOW_STATE)) setTimeout(answer, 4000);
	else answer();
}).listen(APP.port);

// The browser tests speak to this reverse proxy at the public preview port. It owns one edge
// behavior Cloudflare owns in production: the trusted client-address header exists only after the
// edge, never in the browser. A browser test marks only its requests to ID with a harmless
// test-only header; this proxy translates that mark and strips it before the Worker.
// Keep clear of the app server (+1) and the conformance suite's published nginx/API ports (+2/+3).
const BACKEND_PORT = E2E_PORT + 10;
const proxy = createServer((incoming, response) => {
	const headers = { ...incoming.headers };
	const client = headers["x-gateweave-e2e-client"];
	delete headers["x-gateweave-e2e-client"];
	if (typeof client === "string") headers["cf-connecting-ip"] = client;
	const outgoing = upstreamRequest(
		{
			host: "localhost",
			port: BACKEND_PORT,
			method: incoming.method,
			path: incoming.url,
			headers,
		},
		(upstream) => {
			response.writeHead(upstream.statusCode ?? 502, upstream.headers);
			upstream.pipe(response);
		},
	);
	outgoing.on("error", () => {
		if (!response.headersSent) response.writeHead(502);
		response.end();
	});
	incoming.pipe(outgoing);
});
// The conformance suite's container reaches the proxy at a host address other than localhost.
proxy.listen(E2E_PORT, process.env.ID_E2E_HOST || "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => proxy.close());

const server = spawn(
	process.execPath,
	[
		resolve(root, "node_modules/vite/bin/vite.js"),
		"preview",
		"--port",
		String(BACKEND_PORT),
		"--strictPort",
	],
	{
		stdio: "inherit",
		env: { ...process.env, ID_STATE_DIR: state },
	},
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));
