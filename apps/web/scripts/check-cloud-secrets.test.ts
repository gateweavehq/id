import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { unstable_readConfig } from "wrangler";
import { checkCloudSecrets } from "./check-cloud-secrets.mjs";

const manifest = JSON.parse(readFileSync(new URL("cloud-secrets.json", import.meta.url), "utf8"));
const names = [
	"BETTER_AUTH_SECRET",
	"BETTER_AUTH_URL",
	"OIDC_PAIRWISE_SECRET",
	"PASSKEY_HANDLE_SECRET",
];
const records = (present: string[]) =>
	JSON.stringify(present.map((name) => ({ name, type: "secret_text" })));
const check = (stdout: string) =>
	checkCloudSecrets({
		worker: "gateweave-id",
		requirements: manifest,
		run: () => ({ stdout, status: 0 }),
	});

describe("production secret preflight", () => {
	it("checks the committed target and required names", () => {
		expect(manifest).toEqual({
			worker: "gateweave-id",
			environment: "cloud",
			requiredSecrets: names,
		});
		const config = fileURLToPath(new URL("../../../wrangler.jsonc", import.meta.url));
		expect(unstable_readConfig({ config, env: "cloud" }, { hideWarnings: true }).name).toBe(
			manifest.worker,
		);
	});

	it("runs the installed Wrangler against the cloud environment", () => {
		const run = vi.fn(() => ({ status: 0, stdout: records(names) }));
		expect(checkCloudSecrets({ worker: manifest.worker, requirements: manifest, run })).toBe(
			"cloud: required secrets verified.",
		);
		expect(run).toHaveBeenCalledWith(["secret", "list", "--env", "cloud", "--format", "json"]);
		expect(check(records([...names, "EXTRA_SECRET"]))).toBe("cloud: required secrets verified.");
	});

	it.each(names)("refuses when %s is missing", (missing) => {
		expect(check(records(names.filter((name) => name !== missing)))).toBe(
			`cloud: missing ${missing}.`,
		);
	});

	it("fails closed for command failure, missing Worker, and malformed output", () => {
		const failed = { status: 1, stdout: "child output marker", stderr: "child error marker" };
		expect(() =>
			checkCloudSecrets({ worker: manifest.worker, requirements: manifest, run: () => failed }),
		).toThrow(new Error("cloud: secret preflight failed."));
		expect(() =>
			checkCloudSecrets({
				worker: "another-worker",
				requirements: manifest,
				run: () => ({ status: 0, stdout: records(names) }),
			}),
		).toThrow("cloud: secret preflight failed.");
		for (const output of ["not JSON", "{}", '[{"name":"BETTER_AUTH_SECRET"}]']) {
			expect(() => check(output)).toThrow("cloud: secret preflight failed.");
		}
	});

	it("places the check only in production after install and before Deploy", () => {
		const workflow = readFileSync(
			new URL("../../../.github/workflows/deploy.yml", import.meta.url),
			"utf8",
		);
		const [staging, production] = workflow.split("  production:\n");
		expect(staging).not.toContain("check-cloud-secrets.mjs");
		expect(production).toMatch(
			/- run: pnpm install --frozen-lockfile\n\s+- name: Check production secrets\n\s+run: node apps\/web\/scripts\/check-cloud-secrets\.mjs[\s\S]*?- name: Deploy/,
		);
	});
});
