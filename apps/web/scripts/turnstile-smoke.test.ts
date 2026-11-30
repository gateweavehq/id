import { describe, expect, it } from "vitest";
import {
	assertNoConfiguredTestKeys,
	smokeProductionTurnstile,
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

	it("fails with a test site key", async () => {
		await expect(
			smokeProductionTurnstile(
				"https://id.example.com",
				async () => new Response('<script>turnstileSiteKey:"1x00000000000000000000AA"</script>'),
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
