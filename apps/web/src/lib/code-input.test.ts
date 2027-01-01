import { describe, expect, it } from "vitest";
import { keepCodeDigits } from "./code-input";

describe("a field for a six-digit code", () => {
	it.each([
		["123 456", "123456"],
		["123-456", "123456"],
		[" 123\u00A0456 ", "123456"],
		["123\u2013456", "123456"],
		["1234567", "123456"],
		["12 ", "12"],
		["12a", "12a"],
	])("reads %j as %s", (typed, kept) => {
		const currentTarget = { value: typed };
		keepCodeDigits({ currentTarget });
		expect(currentTarget.value).toBe(kept);
	});
});
