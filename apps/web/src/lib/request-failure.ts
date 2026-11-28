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
