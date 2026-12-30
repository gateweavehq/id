import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { paraglideVitePlugin } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { APP_PORT, E2E_PORT, TURNSTILE_STAND_IN_PATH } from "./e2e/ports.ts";
import { devSecrets } from "./scripts/dev-secrets.ts";
import { TURNSTILE_TEST_KEYS } from "./src/lib/turnstile-test-keys.ts";

export default defineConfig(({ command }) => ({
	resolve: { tsconfigPaths: true },
	// The browser tests' Turnstile stand-in (e2e/server.mjs). Defined in no other build, so no
	// deployment has the setting, and it applies only to the always-pass test pair.
	define:
		process.env.ID_E2E && process.env.ID_E2E_TURNSTILE === "1"
			? {
					"import.meta.env.ID_E2E_TURNSTILE_VERIFY_URL": JSON.stringify(
						`http://localhost:${APP_PORT}${TURNSTILE_STAND_IN_PATH}`,
					),
				}
			: {},
	plugins: [
		devtools(),
		cloudflare({
			// At the repository root, for the "Deploy to Cloudflare" button (see wrangler.jsonc).
			configPath: "../../wrangler.jsonc",
			viteEnvironment: { name: "ssr" },
			// The browser tests keep their data apart from `bun run dev` (see e2e/server.mjs).
			persistState: process.env.ID_STATE_DIR ? { path: process.env.ID_STATE_DIR } : true,
			config: (config) => {
				// The browser tests' build has email on, because signing up takes a code (see
				// e2e/build.mjs). Nothing is sent: each message is saved to a file. It has GitHub on
				// too, and those tests stop the browser at GitHub's door, and links to legal pages. The
				// conformance suite wants https, so it reaches the same build at another address.
				const e2e = process.env.ID_E2E
					? {
							vars: {
								...config.vars,
								BETTER_AUTH_URL: process.env.ID_E2E_URL ?? `http://localhost:${E2E_PORT}`,
								PASSKEY_HANDLE_SECRET: "passkey-handle-secret-for-browser-tests-only",
								OIDC_PAIRWISE_SECRET: "pairwise-secret-for-browser-tests-only",
								EMAIL_FROM: "Gateweave ID <id@example.com>",
								GITHUB_CLIENT_ID: "client-for-browser-tests",
								GITHUB_CLIENT_SECRET: "secret-for-browser-tests",
								// The conformance suite uses this deterministic build too; only browser
								// sign-in tests ask for the always-pass widget.
								...(process.env.ID_E2E_TURNSTILE === "1"
									? {
											TURNSTILE_SITE_KEY: TURNSTILE_TEST_KEYS.alwaysPass.siteKey,
											TURNSTILE_SECRET_KEY: TURNSTILE_TEST_KEYS.alwaysPass.secretKey,
											TURNSTILE_TEST_MODE: "1",
										}
									: {}),
								LEGAL_NOTICE_URL: "https://legal.example/notice",
								PRIVACY_POLICY_URL: "https://legal.example/privacy",
								TERMS_URL: "https://legal.example/terms",
							},
						}
					: {};
				if (command !== "serve") return e2e;
				// In dev only: `secrets.required` would drop the optional settings in .dev.vars.
				return { secrets: { required: devSecrets(config.secrets?.required ?? [], devVarsKeys()) } };
			},
		}),
		tailwindcss(),
		paraglideVitePlugin({
			project: "./project.inlang",
			outdir: "./src/paraglide",
			outputStructure: command === "serve" ? "locale-modules" : "virtual-modules",
			emitTsDeclarations: true,
		}),
		tanstackStart(),
		viteReact(),
		rootDeployConfig(),
	],
}));

/**
 * Wrangler finds the build output through .wrangler/deploy/config.json, which the Cloudflare
 * plugin writes next to this file. Workers Builds runs the commands people do not write, like
 * `npx wrangler preview` for a branch, from the repository root, so that needs a copy too.
 */
function rootDeployConfig(): Plugin {
	return {
		name: "id:root-deploy-config",
		apply: "build",
		applyToEnvironment: (environment) => environment.name === "ssr",
		writeBundle: {
			order: "post",
			sequential: true,
			handler() {
				const from = join(this.environment.config.root, ".wrangler", "deploy");
				const to = fileURLToPath(new URL("../../.wrangler/deploy", import.meta.url));
				const rebase = (path: string) => relative(to, resolve(from, path));
				const config = JSON.parse(readFileSync(join(from, "config.json"), "utf8"));
				config.configPath = rebase(config.configPath);
				if (config.prerenderWorkerConfigPath) {
					config.prerenderWorkerConfigPath = rebase(config.prerenderWorkerConfigPath);
				}
				config.auxiliaryWorkers = config.auxiliaryWorkers.map((worker: { configPath: string }) => ({
					configPath: rebase(worker.configPath),
				}));
				mkdirSync(to, { recursive: true });
				writeFileSync(join(to, "config.json"), JSON.stringify(config));
			},
		},
	};
}

/** The names (never the values) of the keys .dev.vars sets to something. */
function devVarsKeys(): Set<string> {
	try {
		const text = readFileSync(new URL("../../.dev.vars", import.meta.url), "utf8");
		return new Set(
			[...text.matchAll(/^\s*([A-Z0-9_]+)\s*=\s*\S/gm)].map((match) => match[1] ?? ""),
		);
	} catch {
		return new Set();
	}
}
