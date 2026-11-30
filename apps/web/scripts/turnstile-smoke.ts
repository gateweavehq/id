import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TURNSTILE_TEST_KEYS = JSON.parse(
	readFileSync(
		fileURLToPath(new URL("../src/lib/turnstile-test-keys.json", import.meta.url)),
		"utf8",
	),
) as Record<string, { siteKey: string; secretKey: string }>;

/** Cloudflare's published Turnstile test keys. Public values, safe to commit. */
export const TURNSTILE_TEST_SITE_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ siteKey }) => siteKey),
);
export const TURNSTILE_TEST_SECRET_KEYS = new Set<string>(
	Object.values(TURNSTILE_TEST_KEYS).map(({ secretKey }) => secretKey),
);
const TURNSTILE_TEST_KEYS_ALL = new Set<string>([
	...TURNSTILE_TEST_SITE_KEYS,
	...TURNSTILE_TEST_SECRET_KEYS,
]);

export function assertNoConfiguredTestKeys(values: Record<string, string | undefined>): void {
	const offenders = Object.entries(values).filter(
		([name, value]) =>
			value &&
			(name.endsWith("SITE_KEY") || name.endsWith("SECRET_KEY")) &&
			TURNSTILE_TEST_KEYS_ALL.has(value),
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

/** The build marker the deploy script asks Vite to put in every page head. */
export function turnstileBuildMarkerIn(html: string): string | undefined {
	const tag = /<meta\b[^>]*name=["']gateweave-build["'][^>]*>/i.exec(html)?.[0];
	return tag ? /\bcontent=["']([^"']+)["']/i.exec(tag)?.[1] : undefined;
}

/** The public production smoke after a deploy: the page must serve a real, non-test site key. */
export async function smokeProductionTurnstile(
	origin: string,
	fetcher: typeof fetch = fetch,
	attempts = 12,
	options: { expectedBuild?: string; sleep?: (ms: number) => Promise<void> } = {},
): Promise<string> {
	const sleep =
		options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	let html = "";
	let lastStatus = 0;
	let oldBuild = false;
	for (let attempt = 0; attempt < attempts; attempt += 1) {
		let response: Response;
		try {
			response = await fetcher(`${origin}/signup`, {
				headers: { "user-agent": "Gateweave ID deploy smoke", "cache-control": "no-cache" },
			});
		} catch {
			if (attempt + 1 === attempts) throw new Error("Production sign-up could not be reached");
			await sleep(5000);
			continue;
		}
		if (response.ok) {
			const candidate = await response.text();
			if (!options.expectedBuild || turnstileBuildMarkerIn(candidate) === options.expectedBuild) {
				html = candidate;
				break;
			}
			oldBuild = true;
		} else {
			lastStatus = response.status;
		}
		if (attempt + 1 !== attempts) await sleep(5000);
	}
	if (!html) {
		if (oldBuild) throw new Error("Production sign-up is still serving the previous deployment");
		throw new Error(`Production sign-up answered ${lastStatus}, not 200`);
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
