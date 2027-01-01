import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";
import { and, eq, exists, isNotNull, isNull, or } from "drizzle-orm";
import type { Database } from "../db";
import { schema } from "../db";
import type { OwedLogout } from "../logout-outbox";

// "Signed out as a whole" in docs/architecture.md.

export interface AccountLogoutConfig {
	/** The one the provider makes pairwise subjects with. */
	pairwiseSecret: string;
	/** Hands one logout to the queue. */
	send: (logout: OwedLogout) => Promise<void>;
	/** Counts a logout that no app will get. */
	lost: (() => Promise<void>) | undefined;
}

/**
 * The apps this person has used that take a back-channel logout, each with the subject it knows
 * them by. Ask before their consents and tokens go.
 */
async function appsUsedBy(
	db: Database,
	userId: string,
	pairwiseSecret: string,
): Promise<OwedLogout[]> {
	const { oauthClient, oauthConsent, oauthAccessToken, oauthRefreshToken } = schema;
	const holds = (table: typeof oauthConsent | typeof oauthAccessToken | typeof oauthRefreshToken) =>
		exists(
			db
				.select({ id: table.id })
				.from(table)
				.where(and(eq(table.clientId, oauthClient.clientId), eq(table.userId, userId))),
		);
	const apps = await db
		.select({
			clientId: oauthClient.clientId,
			subjectType: oauthClient.subjectType,
			redirectUris: oauthClient.redirectUris,
		})
		.from(oauthClient)
		.where(
			and(
				isNotNull(oauthClient.backchannelLogoutUri),
				or(isNull(oauthClient.disabled), eq(oauthClient.disabled, false)),
				or(holds(oauthConsent), holds(oauthAccessToken), holds(oauthRefreshToken)),
			),
		)
		.all();
	return Promise.all(
		apps.map(async ({ clientId, subjectType, redirectUris }) => ({
			clientId,
			// As the provider computes it (Core 1.0, section 8.1): the sector is the redirect host.
			sub:
				subjectType === "pairwise"
					? await makeSignature(
							`${new URL((redirectUris as string[])[0] ?? "").host}.${userId}`,
							pairwiseSecret,
						)
					: userId,
		})),
	);
}

/**
 * Finds whom to tell that a person's whole account was signed out. The answer sends each app a
 * logout that names the person and no session. Neither step ever fails what signs them out.
 */
export async function prepareAccountLogout(
	db: Database,
	userId: string,
	config: AccountLogoutConfig | undefined,
	inBackground: ((work: Promise<unknown>) => void) | undefined,
): Promise<() => Promise<void>> {
	if (!config) return async () => {};
	const failed = (error: unknown) => {
		const kind = error instanceof Error ? error.name : "unknown";
		console.warn(`could not tell apps that an account was signed out: ${kind}`);
	};
	let logouts: OwedLogout[] = [];
	let unread = false;
	try {
		logouts = await appsUsedBy(db, userId, config.pairwiseSecret);
	} catch (error) {
		failed(error);
		unread = true;
	}
	return async () => {
		// Counted only now: a request that is refused signs nobody out, so nothing was lost.
		if (unread) await config.lost?.();
		const sent = Promise.all(logouts.map((logout) => config.send(logout))).catch(failed);
		if (inBackground) inBackground(sent);
		else await sent;
	};
}

const RESET_PASSWORD = "/reset-password";
/** Not `/revoke-other-sessions`, which keeps this browser signed in, here and in its apps. */
const SIGNS_OUT = new Set([RESET_PASSWORD, "/change-password", "/revoke-sessions"]);

/** Whose account a request is about to sign out. */
async function whose(ctx: GenericEndpointContext): Promise<string | undefined> {
	if (ctx.path !== RESET_PASSWORD) return (await getSessionFromCtx(ctx))?.user.id;
	const token: unknown = ctx.body?.token ?? ctx.query?.token;
	if (typeof token !== "string") return;
	const row = await ctx.context.internalAdapter.findVerificationValue(`reset-password:${token}`);
	return row && row.expiresAt > new Date() ? row.value : undefined;
}

/**
 * A reset, a changed password and "Sign out of everything" tell each app the person used. The list
 * is made before the endpoint runs, and sent only once it has done what was asked. Deleting an
 * account does the same from its own endpoint.
 */
export function accountLogout(db: Database, config: AccountLogoutConfig): BetterAuthPlugin {
	// By request: what was found before an endpoint ran, for after it.
	const found = new WeakMap<object, () => Promise<void>>();
	const matcher = ({ path }: { path?: string }) => SIGNS_OUT.has(path ?? "");
	return {
		id: "account-logout",
		hooks: {
			before: [
				{
					matcher,
					handler: createAuthMiddleware(async (ctx) => {
						const key = ctx.request ?? ctx.headers;
						const userId = await whose(ctx);
						if (!key || !userId) return;
						const run = ctx.context.runInBackground;
						found.set(key, await prepareAccountLogout(db, userId, config, run));
					}),
				},
			],
			after: [
				{
					matcher,
					handler: createAuthMiddleware(async (ctx) => {
						const key = ctx.request ?? ctx.headers;
						const send = key && found.get(key);
						const answer = ctx.context.returned;
						if (!send || !answer || isAPIError(answer)) return;
						await send();
					}),
				},
			],
		},
	};
}
