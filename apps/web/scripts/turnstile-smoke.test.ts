import { describe, expect, it } from "vitest";
import {
	assertNoConfiguredTestKeys,
	smokeProductionTurnstile,
	turnstileBuildMarkerIn,
	turnstileSiteKeysIn,
} from "./turnstile-smoke.ts";

describe("production Turnstile smoke", () => {
	it("refuses a configured test key without printing its value", () => {
		expect(() =>
			assertNoConfiguredTestKeys({ TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" }),
		).toThrow("Production Turnstile uses a published test key: TURNSTILE_SECRET_KEY");
		expect(() =>
			assertNoConfiguredTestKeys({ TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" }),
		).not.toThrow("1x0000000000000000000000000000000AA");
	});

	it("refuses invisible and cross-pasted published keys", () => {
		for (const key of ["1x00000000000000000000BB", "2x00000000000000000000BB"]) {
			expect(() => assertNoConfiguredTestKeys({ TURNSTILE_SITE_KEY: key })).toThrow(
				"published test key",
			);
			expect(() => assertNoConfiguredTestKeys({ TURNSTILE_SECRET_KEY: key })).toThrow(
				"published test key",
			);
		}
		expect(() =>
			assertNoConfiguredTestKeys({ TURNSTILE_SECRET_KEY: "1x00000000000000000000AA" }),
		).toThrow("published test key");
		expect(() =>
			assertNoConfiguredTestKeys({ TURNSTILE_SITE_KEY: "1x0000000000000000000000000000000AA" }),
		).toThrow("published test key");
	});

	it("finds the serialized site key", () => {
		expect(turnstileSiteKeysIn('<script>turnstileSiteKey:"0x4AAAAAAB-real"</script>')).toEqual([
			"0x4AAAAAAB-real",
		]);
	});

	it("passes with a real site key", async () => {
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () => new Response('<script>turnstileSiteKey:"0x4AAAAAAB-real"</script>'),
				1,
			),
		).resolves.toBe("0x4AAAAAAB-real");
	});

	// Keep this independent of the app's key set so an omitted published site key breaks the test.
	it.each([
		"1x00000000000000000000AA",
		"2x00000000000000000000AB",
		"1x00000000000000000000BB",
		"2x00000000000000000000BB",
		"3x00000000000000000000FF",
	])("fails when the page serves test site key %s", async (key) => {
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () => new Response(`<script>turnstileSiteKey:"${key}"</script>`),
				1,
			),
		).rejects.toThrow("published Turnstile test key");
	});

	it("fails when a test key follows the real key", async () => {
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () =>
					new Response(
						'<script>turnstileSiteKey:"0x4AAAAAAB-real"</script><script>turnstileSiteKey:"1x00000000000000000000AA"</script>',
					),
				1,
			),
		).rejects.toThrow("published Turnstile test key");
	});

	it("fails when the page serves two different real keys", async () => {
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () =>
					new Response(
						'<script>turnstileSiteKey:"0x4AAAAAAB-one"</script><script>turnstileSiteKey:"0x4AAAAAAB-two"</script>',
					),
				1,
			),
		).rejects.toThrow("more than one Turnstile site key");
	});

	it("fails when no site key is served", async () => {
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () => new Response("<html></html>"),
				1,
			),
		).rejects.toThrow("no Turnstile site key");
	});
});

describe("deployment build markers", () => {
	const page = (marker: string, key = "0x4AAAAAAB-real") =>
		`<html><head><meta name="gateweave-build" content="${marker}"></head><script>turnstileSiteKey:"${key}"</script></html>`;

	it("reads the marker", () => {
		expect(turnstileBuildMarkerIn(page("new-build"))).toBe("new-build");
		expect(turnstileBuildMarkerIn('<meta content="new-build" name="gateweave-build">')).toBe(
			"new-build",
		);
	});

	it("waits past an answer from the previous deployment", async () => {
		let calls = 0;
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () => {
					calls += 1;
					return new Response(page(calls === 1 ? "old-build" : "new-build"));
				},
				2,
				{ expectedBuild: "new-build", sleep: async () => {} },
			),
		).resolves.toBe("0x4AAAAAAB-real");
		expect(calls).toBe(2);
	});

	it("fails when only the previous deployment answers", async () => {
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () => new Response(page("old-build")),
				1,
				{ expectedBuild: "new-build", sleep: async () => {} },
			),
		).rejects.toThrow("previous deployment");
	});
});
