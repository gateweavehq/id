import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import * as v from "valibot";
import type { Mailer } from "../email/mailer";
import { passwordChangedEmail } from "../email/templates";
import { preferredLanguage } from "../preferred-language";

const CHANGE_PASSWORD = "/change-password";

/** What the route answers with once it has worked, and an error is not. */
const passwordChanged = v.object({ user: v.object({ email: v.string() }) });

/**
 * What changing a password does beyond changing it, with a stolen cookie in mind. It ends every
 * session whatever the request asks, since whoever knew the old password may be why it is changing
 * and may be the one asking. And it emails the person, which may be how they first hear of it.
 */
export function passwordChange(mailer: Mailer | undefined, reach?: string): BetterAuthPlugin {
	const matcher = ({ path }: { path?: string | undefined }) => path === CHANGE_PASSWORD;
	return {
		id: "password-change",
		hooks: {
			before: [
				{
					matcher,
					handler: createAuthMiddleware(async () => ({
						context: { body: { revokeOtherSessions: true } },
					})),
				},
			],
			after: [
				{
					matcher,
					handler: createAuthMiddleware(async (ctx) => {
						const changed = v.safeParse(passwordChanged, ctx.context.returned);
						if (!changed.success || !mailer) return;
						const { email } = changed.output.user;
						// The password has changed by now, so a failed email must not say otherwise.
						const language = preferredLanguage(ctx.headers?.get("accept-language"));
						const told = mailer
							.send({
								to: email,
								notice: true,
								...passwordChangedEmail({ email, server: ctx.context.baseURL, language, reach }),
							})
							.catch((error: unknown) => {
								const kind = error instanceof Error ? error.name : "unknown";
								console.warn(`could not send the email about a changed password: ${kind}`);
							});
						await ctx.context.runInBackgroundOrAwait(told);
					}),
				},
			],
		},
		rateLimit: [{ pathMatcher: (path) => path === CHANGE_PASSWORD, window: 60, max: 5 }],
	};
}
