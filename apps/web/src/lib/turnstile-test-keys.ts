/** Cloudflare's published test keys. They are public and safe to commit, but never production keys. */
export const TURNSTILE_TEST_KEYS = {
	alwaysPass: {
		siteKey: "1x00000000000000000000AA",
		secretKey: "1x0000000000000000000000000000000AA",
	},
	alwaysFail: {
		siteKey: "2x00000000000000000000AB",
		secretKey: "2x0000000000000000000000000000000AA",
	},
	timeoutOrDuplicate: {
		siteKey: "1x00000000000000000000AA",
		secretKey: "3x0000000000000000000000000000000AA",
	},
	interactive: {
		siteKey: "3x00000000000000000000FF",
		secretKey: "1x0000000000000000000000000000000AA",
	},
} as const;

const TEST_SITE_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ siteKey }) => siteKey),
);
const TEST_SECRET_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ secretKey }) => secretKey),
);

/** True when either value is one of Cloudflare's published test keys. */
export function hasTurnstileTestKey(siteKey?: string, secretKey?: string): boolean {
	return Boolean(
		(siteKey && TEST_SITE_KEYS.has(siteKey)) || (secretKey && TEST_SECRET_KEYS.has(secretKey)),
	);
}
