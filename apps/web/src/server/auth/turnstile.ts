import type { AuthContext } from "better-auth";
import { captcha } from "better-auth/plugins/captcha";
import type { Database } from "../db";
import { recordTurnstile } from "../jobs";

type CaptchaOptions = Parameters<typeof captcha>[0];

/** What Siteverify answers when the fault is the deployment's secret or its own, and not the token. */
const NOT_THE_TOKEN = ["missing-input-secret", "invalid-input-secret", "internal-error"];

/** The longest token Turnstile makes. Siteverify failing on a longer one says nothing about Siteverify. */
const TOKEN_LIMIT = 2048;

/** Shown to whoever fills in the form. Nothing was done yet, so trying again is safe. */
export const CHECK_UNAVAILABLE = {
	code: "TURNSTILE_UNAVAILABLE",
	message: "The check that you are a person is not working right now. Try again in a few minutes.",
};

/**
 * Better Auth's Turnstile check, which lets nobody through when it cannot be made. This says so, in
 * place of blaming the person, and keeps it for the job health: with a wrong secret nobody gets past
 * the forms it guards, and only the log would show why.
 */
export function turnstileCheck(
	options: CaptchaOptions,
	db: Database,
	runInBackground: ((work: Promise<unknown>) => void) | undefined,
) {
	const plugin = captcha(options);
	return {
		...plugin,
		onRequest: async (request: Request, ctx: AuthContext) => {
			const token = request.headers.get("x-captcha-response");
			if (!token || token.length > TOKEN_LIMIT || !isGuarded(request, ctx, options)) {
				return plugin.onRequest(request, ctx);
			}
			// The plugin tells only its log what Siteverify answered.
			let blamed = false;
			const logger = {
				...ctx.logger,
				warn: (message: string, ...details: unknown[]) => {
					blamed ||= details.some(blamesTheServer);
					ctx.logger.warn(message, ...details);
				},
			};
			const answer = await plugin.onRequest(
				request,
				Object.create(ctx, { logger: { value: logger } }) as AuthContext,
			);
			const unavailable = blamed || answer?.response.status === 500;
			const recorded = recordTurnstile(db, !unavailable);
			if (runInBackground) runInBackground(recorded);
			else await recorded;
			return unavailable ? { response: Response.json(CHECK_UNAVAILABLE, { status: 503 }) } : answer;
		},
	};
}

function blamesTheServer(details: unknown): boolean {
	if (typeof details !== "object" || details === null || !("errorCodes" in details)) return false;
	const { errorCodes } = details;
	return Array.isArray(errorCodes) && errorCodes.some((code) => NOT_THE_TOKEN.includes(code));
}

function isGuarded(request: Request, ctx: AuthContext, options: CaptchaOptions): boolean {
	// As the plugin reads it: it guards an address with a slash at its end too.
	const path = new URL(request.url).pathname.replace(/\/+$/, "");
	const base = new URL(ctx.baseURL).pathname.replace(/\/+$/, "");
	return options.endpoints?.some((endpoint) => path === `${base}${endpoint}`) ?? false;
}
