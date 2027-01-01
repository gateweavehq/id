import { env } from "cloudflare:workers";
import handler from "@tanstack/react-start/server-entry";
import { createDb } from "./server/db";
import { mailer, senderUnreadable } from "./server/email";
import { finishAnswer } from "./server/finish-answer";
import {
	CODE_MAIL,
	GITHUB_SIGN_IN,
	INVITATION_MAIL,
	jobHealthResponse,
	TURNSTILE,
	TURNSTILE_PAGE,
} from "./server/jobs";
import { runCron } from "./server/logout-outbox";
import { deliverMissedLogouts } from "./server/logouts";
import { newNonce, withSecurityHeaders } from "./server/security-headers";

export { RateLimiter } from "./server/rate-limit";

const turnstile = Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);

/** A staging deployment is a copy: none of it belongs in a search engine. */
const staging = env.GATEWEAVE_ENVIRONMENT === "staging";

/** The jobs this deployment does not run, which `/health/jobs` leaves out. */
const jobsOff = new Set([
	...(env.LOGOUTS ? [] : ["logout-handoff"]),
	...(mailer || senderUnreadable ? [] : [CODE_MAIL, INVITATION_MAIL]),
	...(turnstile ? [] : [TURNSTILE, TURNSTILE_PAGE]),
	...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET ? [] : [GITHUB_SIGN_IN]),
]);
const jobsBroken = new Set(senderUnreadable ? [CODE_MAIL, INVITATION_MAIL] : []);

/**
 * A branch's Preview gets none of the Worker's bindings or secrets, and accounts can't be run safely
 * without the database and the secret. So such a deployment serves nothing else.
 */
function notSetUp() {
	return new Response(
		"This deployment has no database or no BETTER_AUTH_SECRET, so it serves nothing. A Preview of a branch gets neither by itself: see Preview builds in docs/self-hosting.md.\n",
		{ status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
	);
}

export default {
	async fetch(request) {
		if (!env.DB || !env.BETTER_AUTH_SECRET) return notSetUp();
		const nonce = newNonce();
		if (new URL(request.url).pathname === "/health/jobs") {
			const health = await jobHealthResponse(request, createDb(env.DB), jobsOff, jobsBroken);
			return withSecurityHeaders(request, health, { nonce, turnstile, staging });
		}
		const response = await finishAnswer(handler.fetch(request, { context: { nonce } }));
		// Vite's dev server adds inline scripts of its own for hot reload, which have no nonce.
		if (import.meta.env.DEV) return response;
		return withSecurityHeaders(request, response, { nonce, turnstile, staging });
	},
	// The short cron retries logout handoffs; the daily cron also prunes expired identity rows.
	async scheduled(controller) {
		await runCron(createDb(env.DB), controller.cron, env.LOGOUTS);
	},
	async queue(batch) {
		await deliverMissedLogouts(batch);
	},
} satisfies ExportedHandler<Cloudflare.Env>;
