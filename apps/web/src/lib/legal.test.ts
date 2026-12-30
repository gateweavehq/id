import { describe, expect, it } from "vitest";
import { legalEntries } from "./legal";

describe("legalEntries", () => {
	const notice = "https://example.com/notice";
	const privacy = "https://example.com/privacy";
	const terms = "https://example.com/terms";

	it("shows no links when none are set", () => {
		expect(legalEntries(undefined)).toEqual([]);
		expect(legalEntries({})).toEqual([]);
	});

	it("labels and orders the links regardless of the order of the settings", () => {
		expect(legalEntries({ terms, privacy, notice })).toEqual([
			{ kind: "notice", label: "Legal notice", href: notice },
			{ kind: "privacy", label: "Privacy", href: privacy },
			{ kind: "terms", label: "Terms", href: terms },
		]);
	});

	it("shows only the terms when only terms are set", () => {
		expect(legalEntries({ terms })).toEqual([{ kind: "terms", label: "Terms", href: terms }]);
	});

	it("skips an empty address and keeps the other links", () => {
		expect(legalEntries({ notice, privacy: "", terms })).toEqual([
			{ kind: "notice", label: "Legal notice", href: notice },
			{ kind: "terms", label: "Terms", href: terms },
		]);
	});
});
