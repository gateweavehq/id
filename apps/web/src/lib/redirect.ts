const BASE = "http://id.invalid";

/**
 * A same-origin path to go to after signing in, or null if `value` is not one. Absolute and
 * protocol-relative URLs are refused, so the login page cannot send people to another site.
 */
export function safeRedirect(value: string | null | undefined): string | null {
	if (!value?.startsWith("/")) return null;
	try {
		const url = new URL(value, BASE);
		if (url.origin !== BASE) return null;
		// Dot segments can leave a path that starts with "//", which a browser reads as another host.
		if (url.pathname.startsWith("//")) return null;
		return url.pathname + url.search + url.hash;
	} catch {
		return null;
	}
}
