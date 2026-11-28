import { describe, expect, it } from "vitest";
import { requestAfterCheck } from "./request-failure";

describe("requestAfterCheck", () => {
	it("does not send the request when the check cannot run", async () => {
		let sent = false;
		const outcome = await requestAfterCheck(
			async () => {
				throw new Error("check failed");
			},
			async () => {
				sent = true;
				return {};
			},
		);

		expect(outcome).toEqual({ ok: false, failure: "check" });
		expect(sent).toBe(false);
	});

	it("says when the request itself cannot be sent", async () => {
		const outcome = await requestAfterCheck(
			async () => ({}),
			async () => {
				throw new TypeError("network failed");
			},
		);

		expect(outcome).toEqual({ ok: false, failure: "request" });
	});

	it("returns the answer when both steps work", async () => {
		const outcome = await requestAfterCheck(
			async () => ({ proof: "yes" }),
			async (headers) => ({ headers, answer: 42 }),
		);

		expect(outcome).toEqual({ ok: true, result: { headers: { proof: "yes" }, answer: 42 } });
	});
});
