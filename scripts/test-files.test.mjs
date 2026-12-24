import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

// A test file renamed or moved out of the place its runner looks must fail here, not quietly
// stop running. Vitest finds `*.test.ts(x)` in the app's `src/` and `scripts/` (unit) and `*.test.ts`
// in its `test/` (Worker), as apps/web/vitest.config.ts says. `node --test` and `bun test` run the
// root's `scripts/*.test.mjs` through scripts/run-standalone.mjs.
const roots = ["scripts", "apps/web/src", "apps/web/scripts", "apps/web/test"];
const files = roots.flatMap((dir) =>
	readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true })
		.map((name) => `${dir}/${name.replaceAll("\\", "/")}`)
		.filter((name) => !name.includes("node_modules/") && /\.[cm]?[jt]sx?$/.test(name)),
);
const source = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const imports = (name, module) => new RegExp(`from\\s+["']${module}["']`).test(source(name));
const vitestPlace = /^apps\/web\/((src|scripts)\/.+\.test\.tsx?|test\/.+\.test\.ts)$/;
// The Worker suite's harness (test/id-worker.ts) runs inside Vitest without being a test itself.
const vitestHelper = /^apps\/web\/test\/[^/]+\.ts$/;
const nodePlace = /^scripts\/[^/]+\.test\.mjs$/;

test("every file that uses Vitest is where Vitest finds it", () => {
	const stray = files.filter(
		(name) => imports(name, "vitest") && !vitestPlace.test(name) && !vitestHelper.test(name),
	);
	assert.deepEqual(stray, []);
});

test("every file that uses node:test is run by a script", () => {
	const stray = files.filter((name) => imports(name, "node:test") && !nodePlace.test(name));
	assert.deepEqual(stray, []);
});

test("each runner's files use that runner", () => {
	for (const name of files) {
		if (nodePlace.test(name)) assert.ok(imports(name, "node:test"), name);
		else if (vitestPlace.test(name)) assert.ok(imports(name, "vitest"), name);
	}
});
