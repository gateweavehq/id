import { env, waitUntil } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/react-router";
import { getAuth } from "#/server/auth";
import { evenAnswer } from "#/server/auth/even-answer";
import { countedByWhoSentIt } from "#/server/auth/workers-address";
import { createDb } from "#/server/db";
import { gitHubResult } from "#/server/github-result";
import { recordGitHubSignIn } from "#/server/jobs";

const LEGACY_RESET = "/api/auth/reset-password/";

// Here because the handler counts a request first of all, before anything in it can step in.
const handle = async ({ request }: { request: Request }) => {
	const response = await evenAnswer(request, getAuth().handler(await countedByWhoSentIt(request)));
	const gitHub = gitHubResult(request, response);
	if (gitHub !== null) {
		if (gitHub !== true)
			console.warn(`github sign-in failed: ${gitHub}, /api/auth/callback/github`);
		waitUntil(recordGitHubSignIn(createDb(env.DB), gitHub === true));
	}
	const url = new URL(request.url);
	if (
		request.method !== "GET" ||
		!url.pathname.startsWith(LEGACY_RESET) ||
		response.status < 300 ||
		response.status >= 400
	) {
		return response;
	}

	// Better Auth has already checked the token. Move only the valid redirect's copy of it out
	// of the query, where the next request and anything watching it could keep it.
	const location = response.headers.get("location");
	if (!location) return response;
	const redirect = new URL(location, url.origin);
	const token = redirect.searchParams.get("token");
	if (redirect.origin !== url.origin || redirect.pathname !== "/reset-password" || !token) {
		return response;
	}
	redirect.searchParams.delete("token");
	redirect.hash = token;
	const headers = new Headers(response.headers);
	headers.set("location", redirect.href);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
};

export const Route = createFileRoute("/api/auth/$")({
	server: { handlers: { GET: handle, POST: handle } },
});
