import { TURNSTILE_TEST_KEYS } from "../src/lib/turnstile-test-keys.ts";

/** Cloudflare's published Turnstile test keys. Public values, safe to commit. */
export const TURNSTILE_TEST_SITE_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ siteKey }) => siteKey),
);
export const TURNSTILE_TEST_SECRET_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ secretKey }) => secretKey),
);

export function assertNoConfiguredTestKeys(values: Record<string, string | undefined>): void {
	const offenders = Object.entries(values).filter(
		([name, value]) =>
			value &&
			((name.endsWith("SITE_KEY") && TURNSTILE_TEST_SITE_KEYS.has(value)) ||
				(name.endsWith("SECRET_KEY") && TURNSTILE_TEST_SECRET_KEYS.has(value))),
	);
	if (offenders.length) {
		throw new Error(
			`Production Turnstile uses a published test key: ${offenders.map(([name]) => name).join(", ")}`,
		);
	}
}

export function turnstileSiteKeysIn(html: string): string[] {
	return [
		...html.matchAll(/turnstileSiteKey:\s*"([^"]+)"/g),
		...html.matchAll(/data-sitekey=\\?"([^"\\]+)\\?"/g),
	].map(([, key]) => key as string);
}

/** The public production smoke after a deploy: the page must serve a real, non-test site key. */
export async function smokeProductionTurnstile(
	origin: string,
	fetcher: typeof fetch = fetch,
	attempts = 12,
): Promise<string> {
	let html = "";
	for (let attempt = 0; attempt < attempts; attempt += 1) {
		const response = await fetcher(`${origin}/signup`, {
			headers: { "user-agent": "Gateweave ID deploy smoke" },
		});
		if (response.ok) {
			html = await response.text();
			break;
		}
		if (attempt + 1 === attempts) {
			throw new Error(`Production sign-up answered ${response.status}, not 200`);
		}
		await new Promise((resolve) => setTimeout(resolve, 5000));
	}
	const keys = turnstileSiteKeysIn(html);
	if (!keys.length) throw new Error("Production sign-up serves no Turnstile site key");
	if (keys.some((key) => TURNSTILE_TEST_SITE_KEYS.has(key))) {
		throw new Error("Production sign-up serves a published Turnstile test key");
	}
	if (new Set(keys).size !== 1) {
		throw new Error("Production sign-up serves more than one Turnstile site key");
	}
	return keys[0] as string;
}
