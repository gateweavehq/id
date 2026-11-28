/** What a form says when the browser cannot even send its request. */
export const REQUEST_NOT_SENT =
	"The request could not be sent. Check your connection and try again.";

/** Resolves `request`, or null when sending it fails before the server can answer. */
export async function requestOrNull<T>(request: Promise<T>): Promise<T | null> {
	try {
		return await request;
	} catch {
		return null;
	}
}

/** The result of a request that may only be sent after a browser-side check. */
export type CheckedRequest<T> =
	| { ok: true; result: T }
	| { ok: false; failure: "check" | "request" };

/**
 * Runs `check` before `request`, telling the two kinds of failure apart. `request` is never
 * started when the check cannot run.
 */
export async function requestAfterCheck<T>(
	check: () => Promise<Record<string, string>>,
	request: (headers: Record<string, string>) => Promise<T>,
): Promise<CheckedRequest<T>> {
	let headers: Record<string, string>;
	try {
		headers = await check();
	} catch {
		return { ok: false, failure: "check" };
	}
	try {
		return { ok: true, result: await request(headers) };
	} catch {
		return { ok: false, failure: "request" };
	}
}
