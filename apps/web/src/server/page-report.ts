import { env } from "cloudflare:workers";
import { createDb } from "./db";
import { countPageReport } from "./jobs";
import { allowPageReport } from "./rate-limit";

/**
 * `POST /health/client`: a page of ours says that the script of its human check did not run, which
 * no request would otherwise show. There is nothing in it: no body is read and nothing about who
 * sent it is kept. Counted once a network and hour, and always answered the same.
 */
export async function pageReport(request: Request): Promise<Response> {
	if (request.headers.get("origin") !== new URL(request.url).origin) {
		return new Response(null, { status: 403 });
	}
	const address = request.headers.get("cf-connecting-ip");
	if (env.TURNSTILE_SITE_KEY && address && (await allowPageReport(address))) {
		console.warn("page report: the human check did not run, /login");
		await countPageReport(createDb(env.DB));
	}
	return new Response(null, { status: 204 });
}
