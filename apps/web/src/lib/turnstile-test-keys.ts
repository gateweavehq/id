import turnstileTestKeys from "./turnstile-test-keys.json" with { type: "json" };

/** Cloudflare's published test keys. They are public and safe to commit, but never production keys. */
export const TURNSTILE_TEST_KEYS = turnstileTestKeys;

const TEST_SITE_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ siteKey }) => siteKey),
);
const TEST_SECRET_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ secretKey }) => secretKey),
);
const TEST_KEYS = new Set<string>([...TEST_SITE_KEYS, ...TEST_SECRET_KEYS]);

/** True when either value is one of Cloudflare's published test keys, even pasted into the wrong binding. */
export function hasTurnstileTestKey(siteKey?: string, secretKey?: string): boolean {
	return Boolean((siteKey && TEST_KEYS.has(siteKey)) || (secretKey && TEST_KEYS.has(secretKey)));
}
