import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { passkeyUserHandle } from "../src/server/auth/user-handle";

// The handle construction is a contract with every registered passkey: a change to it orphans
// them all. The golden value is the pin that makes any such change deliberate.
describe("passkeyUserHandle", () => {
	it("is the fixed golden digest of the domain-separated account id", () => {
		expect(passkeyUserHandle("fixed-account-id-for-golden-test")).toBe(
			"gMj1RUCSssuFtVYUC6ge7qink4wXDz2gpfLc3cY0nqA",
		);
		// The construction itself, spelled out once so the golden value is not magic.
		expect(passkeyUserHandle("fixed-account-id-for-golden-test")).toBe(
			createHash("sha256")
				.update("gateweave-id:passkey-user-handle:v1:fixed-account-id-for-golden-test")
				.digest("base64url"),
		);
	});

	it("stays within the spec's 64 bytes however long or wide the account id is", () => {
		// Registration hands this string to the authenticator as the user handle, which WebAuthn
		// caps at 64 bytes; a stored account id has no such cap, and a multibyte one is wider
		// still in UTF-8. The digest is fixed-size, so no id can overflow the ceremony.
		for (const userId of ["x".repeat(200), "üser-\u{1f600}-".repeat(30)]) {
			const handle = passkeyUserHandle(userId);
			expect(handle.length).toBe(43);
			expect(handle).toMatch(/^[A-Za-z0-9_-]+$/);
			expect(handle).not.toContain(userId);
		}
	});
});
