/**
 * What a GitHub callback says about the server. Only the codes that no choice of the person's leads
 * to: GitHub or this server's settings refusing the exchange, such as a client secret that ran out.
 */
const OUR_FAULTS = new Set([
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
	const location = response.headers.get("location");
	if (request.method !== "GET" || url.pathname !== CALLBACK || !location) return null;
	if (response.headers.getSetCookie().some((cookie) => cookie.includes("session_token="))) {
		return true;
	}
	const error = new URL(location, url.origin).searchParams.get("error");
	return error && OUR_FAULTS.has(error) ? error : null;
}
