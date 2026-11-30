import { describe, expect, it } from "vitest";
import { TURNSTILE_FAILED } from "#/lib/turnstile";
import { failureMessage } from "./expired-link";

describe("failureMessage", () => {
	it("puts ID's own words in front of a refused captcha token", () => {
		expect(failureMessage({ message: "Captcha verification failed" }, {})).toBe(TURNSTILE_FAILED);
	});

	it("keeps other request failures as they are", () => {
		expect(failureMessage({ message: "The code does not match" }, {})).toBe(
			"The code does not match",
		);
	});
});
