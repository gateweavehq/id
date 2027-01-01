import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewAccountForm, passwordFault } from "#/components/new-account-form";

describe("NewAccountForm", () => {
	it("says that a password is too long, and never lets the browser cut it", () => {
		const long = "test-".repeat(26);
		expect(passwordFault(long, long)).toBe("Password too long");
		expect(passwordFault(long.slice(0, 128), long.slice(0, 128))).toBeNull();
		const html = renderToStaticMarkup(
			<NewAccountForm action="Create account" submit={async () => null} />,
		);
		expect(html.match(/type="password"/g)).toHaveLength(2);
		expect(html).not.toMatch(/maxLength="128"/i);
	});

	it("says that two passwords differ", () => {
		expect(passwordFault("test-test-", "test-tests")).toBe("The passwords do not match");
	});
});
