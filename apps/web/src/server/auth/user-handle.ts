import { createHash } from "node:crypto";

/**
 * The WebAuthn user handle every passkey of one account is registered under, and the one its
 * assertions are verified against (Level 3 §7.2 step 6). A fixed-size domain-separated digest
 * of the account id: the spec caps a user handle at 64 bytes, but nothing caps a stored account
 * id — a long or multibyte one must never reach an authenticator as the handle. The digest is
 * opaque, deterministic and 43 characters for every account, so registration and confirmation
 * share it with nothing stored. The version tag keeps the construction itself unchangeable:
 * bumping it would orphan every registered passkey, which is a migration of its own.
 */
export function passkeyUserHandle(userId: string): string {
	return createHash("sha256")
		.update(`gateweave-id:passkey-user-handle:v1:${userId}`)
		.digest("base64url");
}
