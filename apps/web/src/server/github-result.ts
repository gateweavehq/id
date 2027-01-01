/**
 * What a GitHub callback says about the server. Only the codes that no choice of the person's leads
 * to: GitHub or this server's settings refusing the exchange, such as a client secret that ran out.
 */
const OUR_FAULTS = new Set([
	// Better Auth's word for every refused exchange. It asks for the state first, which is good once,
	// so an old or repeated callback does not get here; the next good sign-in clears the note.
	"invalid_code",
	"unable_to_get_user_info",
	// GitHub's own, which the callback passes on.
	"redirect_uri_mismatch",
	"application_suspended",
	"incorrect_client_credentials",
]);

const CALLBACK = "/api/auth/callback/github";

/** The code of a fault of ours, true for a sign-in that worked, and null for anything else. */
export function gitHubResult(request: Request, response: Response): string | true | null {
	const url = new URL(request.url);
	if (request.method !== "GET" || url.pathname !== CALLBACK) return null;
	// Better Auth gives no redirect when reading the person's profile fails.
	if (response.status >= 500) return "server_error";
	const location = response.headers.get("location");
	if (!location) return null;
	if (response.headers.getSetCookie().some((cookie) => cookie.includes("session_token="))) {
		return true;
	}
	const error = new URL(location, url.origin).searchParams.get("error");
	return error && OUR_FAULTS.has(error) ? error : null;
}
