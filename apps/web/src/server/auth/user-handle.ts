import { createHmac } from "node:crypto";

export function hasPasskeyHandleSecret(secret: string | undefined): secret is string {
	return typeof secret === "string" && secret.length >= 32;
}

/**
 * A 43-character WebAuthn handle that cannot be computed from the account id alone.
 * Rotating the secret requires earlier passkeys to be re-enrolled for in-place confirmation.
 * Passkey sign-in looks up the credential id and never consults this handle.
 */
export function passkeyUserHandle(userId: string, secret: string): string {
	if (!hasPasskeyHandleSecret(secret)) {
		throw new Error("PASSKEY_HANDLE_SECRET must be at least 32 characters");
	}
	return createHmac("sha256", secret)
		.update(`gateweave-id:passkey-user-handle:v2:${userId}`)
		.digest("base64url");
}
