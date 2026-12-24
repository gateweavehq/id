import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		projects: [
			{
				// The app's pure logic, in Node. The Cloudflare and TanStack Start plugins from
				// vite.config.ts are deliberately left out.
				resolve: { tsconfigPaths: true },
				test: {
					name: "unit",
					include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
					// Many tests here run Better Auth on a real local D1. In CI the slowest takes about 1 s,
					// but a slow runner (24 Dec: every step 2 to 4 times slower) took one to 6.6 s, past
					// Vitest's 5 s default. Starting a migrated D1 for a file, in its beforeAll, slows the
					// same way. A test that hangs still fails, only later.
					testTimeout: 20_000,
					hookTimeout: 60_000,
				},
			},
			{
				// The built Worker in workerd (see test/id-worker.ts). Building takes a while.
				test: {
					name: "worker",
					include: ["test/**/*.test.ts"],
					globalSetup: ["./test/global-setup.ts"],
					// The slowest takes about 13 s in CI, and took 29 s on that slow runner.
					testTimeout: 60_000,
					hookTimeout: 60_000,
				},
			},
		],
	},
});
