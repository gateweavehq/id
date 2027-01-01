import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { and, eq, gt, isNull, notExists, or } from "drizzle-orm";
import type { Database } from "../db";
import { schema } from "../db";

const CHANGE_PASSWORD = "/change-password";
const SIGN_OUT_PATHS = new Set(["/revoke-sessions", "/revoke-other-sessions"]);

/**
 * Ends what apps were given on the person's behalf, as an address change does: every access and
 * refresh token of theirs, also a long-lived one, except those of a session that is still signed
 * in. An app that may refresh without the browser then has to ask the person again.
 */
export async function revokeAppTokens(db: Database, userId: string): Promise<void> {
	const now = new Date();
	const ended = (table: typeof schema.oauthRefreshToken | typeof schema.oauthAccessToken) =>
		and(
			eq(table.userId, userId),
			or(
				isNull(table.sessionId),
				notExists(
					db
						.select({ id: schema.session.id })
						.from(schema.session)
						.where(and(eq(schema.session.id, table.sessionId), gt(schema.session.expiresAt, now))),
				),
			),
		);
	const { oauthAccessToken, oauthRefreshToken } = schema;
	// One batch, so that a stop cannot end one kind and leave the other.
	await db.batch([
		db
			.update(oauthAccessToken)
			.set({ revoked: now })
			.where(and(ended(oauthAccessToken), isNull(oauthAccessToken.revoked))),
		// Deleted, not marked as revoked: the provider takes a revoked refresh token that comes back for a
		// stolen one and ends every token the person has in that app, the kept browser's among them.
		db.delete(oauthRefreshToken).where(ended(oauthRefreshToken)),
	]);
}

/**
 * A changed password and "Sign out of everything" (or of the other browsers) also end what apps
 * may refresh, once the sessions have ended. A reset does the same from `onPasswordReset`.
 */
export function appTokens(db: Database): BetterAuthPlugin {
	return {
		id: "app-tokens",
		hooks: {
			after: [
				{
					matcher: ({ path }) => path === CHANGE_PASSWORD || SIGN_OUT_PATHS.has(path ?? ""),
					handler: createAuthMiddleware(async (ctx) => {
						const answer = ctx.context.returned as { user?: { id?: unknown } } | undefined;
						if (!answer || isAPIError(answer) || answer instanceof Response) return;
						const userId =
							ctx.path === CHANGE_PASSWORD ? answer.user?.id : ctx.context.session?.user.id;
						if (typeof userId === "string") await revokeAppTokens(db, userId);
					}),
				},
			],
		},
	};
}
