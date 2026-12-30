import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { devSecrets, OPTIONAL_SECRETS } from "./dev-secrets";

// A setting missing from the list works once deployed and silently does nothing in `bun run dev`.
it("lets local dev load every optional setting the Worker reads", () => {
	const declared = readFileSync(new URL("../src/server/env.d.ts", import.meta.url), "utf8");
	const optional = [...declared.matchAll(/^\s+([A-Z][A-Z0-9_]+)\?:/gm)].map((match) => match[1]);
	expect(optional).toContain("EMAIL_FROM");
	expect(new Set(OPTIONAL_SECRETS)).toEqual(new Set(optional));
});

it("adds only the optional settings that .dev.vars sets", () => {
	expect(devSecrets(["BETTER_AUTH_SECRET"], new Set(["EMAIL_FROM", "SOMETHING_ELSE"]))).toEqual([
		"BETTER_AUTH_SECRET",
		"EMAIL_FROM",
	]);
});

function selfHostingSettings() {
	const guide = readFileSync(new URL("../../../docs/self-hosting.md", import.meta.url), "utf8");
	const settings = guide.split(/^## Settings\s*$/m)[1]?.split(/^#{2,3} /m, 1)[0];
	const table = settings?.match(/^\|\s*Name\s*\|[^\r\n]*\r?\n(?:^\|[^\r\n]*(?:\r?\n|$))+/m)?.[0];
	expect(table, "Self-hosting settings table").toBeDefined();
	return new Set(
		Array.from((table ?? "").matchAll(/^\|\s*`([A-Z][A-Z0-9_]+)`\s*\|/gm), (m) => m[1]),
	);
}

it("gives every optional setting for self-hosting its own row in the Settings table", () => {
	// Tests and Gateweave's own deployments have settings that self-hosters don't need.
	const internal = new Set([
		"ANSWER_FLOOR_MS",
		"LOGOUT_RETRY_SECONDS",
		"GATEWEAVE_ENVIRONMENT",
		"TURNSTILE_TEST_MODE",
	]);
	const settings = selfHostingSettings();
	for (const name of OPTIONAL_SECRETS) {
		if (!internal.has(name)) expect(settings, `Missing row for ${name}`).toContain(name);
	}
});

// Importing Wrangler takes most of this test: 1 to 3 seconds in a full run, and past Vitest's 5-second
// default on a slow first run after an install (seen on Windows, AGT-341).
it("keeps the committed .env.schema in step with every list a setting lives in", async () => {
	const { fileURLToPath } = await import("node:url");
	const { unstable_readConfig } = await import("wrangler");
	const root = new URL("../../../", import.meta.url);
	const schema = readFileSync(new URL(".env.schema", root), "utf8");
	const schemaNames = new Set(
		Array.from(schema.matchAll(/^([A-Z][A-Z0-9_]*)\s*=/gm), (match) => match[1]),
	);

	const declared = readFileSync(new URL("../src/server/env.d.ts", import.meta.url), "utf8");
	const example = readFileSync(new URL(".dev.vars.example", root), "utf8");

	const configPath = fileURLToPath(new URL("wrangler.jsonc", root));
	const required = new Set<string>();
	for (const env of [undefined, "cloud", "staging"]) {
		const config = unstable_readConfig(
			{ config: configPath, ...(env ? { env } : {}) },
			{ hideWarnings: true },
		);
		for (const name of config.secrets?.required ?? []) required.add(name);
	}

	const lists = {
		"env.d.ts": new Set(
			Array.from(declared.matchAll(/^\s+([A-Z][A-Z0-9_]+)\??:\s*\S[^;]*;/gm), (m) => m[1]),
		),
		OPTIONAL_SECRETS: new Set(OPTIONAL_SECRETS),
		".dev.vars.example": new Set(
			Array.from(example.matchAll(/^\s*(?:#\s*)?([A-Z][A-Z0-9_]+)\s*=/gm), (m) => m[1]),
		),
		"self-hosting table": selfHostingSettings(),
		"secrets.required": required,
	};
	const union = new Set(Object.values(lists).flatMap((names) => [...names]));
	for (const [list, names] of Object.entries(lists)) {
		for (const name of names) {
			expect(schemaNames.has(name), `${name} of ${list} missing from .env.schema`).toBe(true);
		}
	}
	for (const name of schemaNames) {
		expect(union.has(name), `${name} in .env.schema is in no list`).toBe(true);
	}
	// The schema declares a shape, never a value: every entry is an empty `NAME =` line.
	// The diagnostic names only the variable, never what the assignment held.
	for (const match of schema.matchAll(/^([A-Z][A-Z0-9_]*)[ \t]*=[ \t]*(\S.*)?$/gm)) {
		const [, name, rhs] = match;
		expect(rhs === undefined, `${name} holds a value in .env.schema`).toBe(true);
	}
	// The pilot marker: the tests' answer floor is documented Test-only, nothing else is.
	const testOnly = Array.from(
		schema.matchAll(/^#[^\n]*\bTest-only\b[^\n]*\n#\s*@optional\s*\n([A-Z][A-Z0-9_]*)\s*=/gm),
		(m) => m[1],
	);
	expect(testOnly).toEqual(["ANSWER_FLOOR_MS"]);
}, 20_000);
