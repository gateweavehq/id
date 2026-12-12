import { describe, expect, it } from "vitest";
import { passkeyUserHandle } from "../src/server/auth/user-handle";

const secret = "passkey-handle-secret-for-worker-tests";
const account = "fixed-account-id-for-golden-test";

describe("passkeyUserHandle", () => {
	it("matches the v2 HMAC golden vector", () => {
		expect(passkeyUserHandle(account, secret)).toBe("kLHz-ciro6ESlRirgyYEY9a07uNFIUOpjn3Y1ucu4NI");
	});

	it("derives different handles under different secrets", () => {
		expect(passkeyUserHandle(account, secret)).not.toBe(passkeyUserHandle(account, `${secret}2`));
	});

	it.each(["", "x".repeat(31)])("rejects an undersized secret", (invalid) => {
		expect(() => passkeyUserHandle(account, invalid)).toThrow("at least 32 characters");
	});

	it("stays within the spec's 64 bytes however long or wide the account id is", () => {
		// Registration hands this string to the authenticator as the user handle, which WebAuthn
		// caps at 64 bytes; a stored account id has no such cap, and a multibyte one is wider
		// still in UTF-8. The digest is fixed-size, so no id can overflow the ceremony.
		for (const userId of ["x".repeat(200), "üser-\u{1f600}-".repeat(30)]) {
			const handle = passkeyUserHandle(userId, secret);
			expect(handle.length).toBe(43);
			expect(handle).toMatch(/^[A-Za-z0-9_-]+$/);
			expect(handle).not.toContain(userId);
		}
	});
});
