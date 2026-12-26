import { getAuthenticatorName, passkey } from "@better-auth/passkey";
import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthEndpoint,
	createAuthMiddleware,
	getSessionFromCtx,
	isAPIError,
} from "better-auth/api";
import { and, eq, exists, inArray, ne, or } from "drizzle-orm";
import * as v from "valibot";
import { object, string } from "#/lib/schema";
import { describeDevice } from "../../lib/device";
import {
	TWO_FACTORS_TO_ADD_A_PASSKEY,
	TWO_FACTORS_TO_REMOVE_A_PASSKEY,
} from "../../lib/sign-in-method";
import type { Database } from "../db";
import { schema } from "../db";
import { factorsBehindOneFactorOrConfirmed } from "./another-factor";
import { confirmationOf } from "./confirm-factor";
import { sessionOf } from "./session-of";
import { hasPasskeyHandleSecret, passkeyUserHandle } from "./user-handle";

const AUTHENTICATE_OPTIONS = "/passkey/generate-authenticate-options";
const VERIFY_AUTHENTICATION = "/passkey/verify-authentication";
const REGISTER_OPTIONS = "/passkey/generate-register-options";
const VERIFY_REGISTRATION = "/passkey/verify-registration";
const RENAME = "/passkey/update-passkey";
const REMOVE = "/account/remove-passkey";

/** Replaced by `REMOVE`, which knows about a person's other ways to sign in. */
export const PASSKEY_CLOSED_PATHS = ["/passkey/delete-passkey"];

const ALREADY_REGISTERED = {
	code: "PASSKEY_ALREADY_REGISTERED",
	message: "This passkey could not be added.",
};
const INVALID_NAME = {
	code: "INVALID_PASSKEY_NAME",
	message: "Enter a name of at most 100 characters.",
};
const LAST_WAY = {
	code: "LAST_WAY_TO_SIGN_IN",
	message: "This is your only way to sign in. Add a password or another passkey first.",
};
const NOT_FOUND = { code: "PASSKEY_NOT_FOUND", message: "There is no such passkey." };

const passkeyName = v.pipe(v.string(), v.trim(), v.minCodePoints(1), v.maxCodePoints(100));

/** A way back in that leaves no row among someone's accounts. */
export async function hasPasskey(db: Database, userId: string): Promise<boolean> {
	const found = await db
		.select({ id: schema.passkey.id })
		.from(schema.passkey)
		.where(eq(schema.passkey.userId, userId))
		.limit(1)
		.get();
	return found !== undefined;
}

export interface PasskeySettings {
	/** Where ID is served. Each passkey is bound to its host for good. */
	baseURL: string;
	passkeyHandleSecret: string | undefined;
	/** Whether someone can sign in with GitHub here, so that it counts as a way to sign in. */
	githubSignIn: boolean;
}

const SESSION_NOT_FRESH = {
	code: "SESSION_NOT_FRESH",
	message: "You signed in a while ago. Sign out and sign in again, then try this again.",
};

/**
 * What `freshSessionMiddleware` asks, with the one opening a confirmation buys: the three passkey
 * paths that change what a person signs in with, and no others. A session too old to be fresh
 * still passes when it holds a confirmation whose ten minutes have not ended, because showing a
 * second factor just now is proof of the same kind. The session's own times are never rewritten to
 * get this: it reads as old as it is everywhere else.
 */
async function requireFreshOrConfirmed(
	ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
) {
	const session = await sessionOf(ctx);
	if (!session)
		throw APIError.from("UNAUTHORIZED", { code: "UNAUTHORIZED", message: "Unauthorized" });
	const { freshAge } = ctx.context.sessionConfig;
	// As `freshSessionMiddleware` reads it: a zero freshness age is freshness turned off, and
	// every session passes, confirmed or not.
	if (freshAge === 0) return session;
	const createdAt = new Date(session.session.createdAt).getTime();
	if (Date.now() - createdAt < freshAge * 1000) return session;
	if (confirmationOf(session) !== null) return session;
	throw APIError.from("FORBIDDEN", SESSION_NOT_FRESH);
}

function freshOrConfirmed() {
	return createAuthMiddleware(async (ctx) => {
		const session = await requireFreshOrConfirmed(ctx);
		return { session };
	});
}

/**
 * Better Auth's passkey plugin, held to what signing in to everything else a person uses demands.
 * See "Passkeys" in docs/architecture.md for why each of these differs from what it does by default.
 */
export function passkeyPlugins(
	db: Database,
	{ baseURL, githubSignIn, passkeyHandleSecret }: PasskeySettings,
) {
	const { hostname, origin } = new URL(baseURL);
	const plugin = passkey({
		rpID: hostname,
		rpName: "Gateweave ID",
		// Without this the plugin also takes any trusted origin the browser reports.
		origin,
		authenticatorSelection: {
			// There is no step that asks for an address first, so a passkey that the browser cannot
			// find by itself could never be used.
			residentKey: "required",
			userVerification: "required",
		},
		registration: {
			// The plugin's own session-and-freshness middlewares are all-or-nothing, and a
			// confirmation must be able to stand in for freshness here. They come off, and the
			// hooks below put back both requirements, with the confirmation opening on freshness.
			requireSession: false,
			// This runs before anything is stored.
			afterVerification: async ({ ctx, verification }) => {
				const info = verification.registrationInfo;
				// For the types: the plugin has already refused an answer without this.
				if (!info) return;
				const [taken] = await db
					.select({ id: schema.passkey.id })
					.from(schema.passkey)
					.where(eq(schema.passkey.credentialID, info.credential.id));
				if (taken) throw APIError.from("BAD_REQUEST", ALREADY_REGISTERED);
				return {
					// A name asked for up front would also go to the authenticator as the account's name,
					// and a person choosing a passkey needs to see their address there.
					name:
						getAuthenticatorName(info.aaguid) ??
						describeDevice(ctx.headers?.get("user-agent") ?? undefined),
				};
			},
		},
	});
	const fields = plugin.schema.passkey.fields;
	return [
		{
			...plugin,
			schema: {
				passkey: {
					...plugin.schema.passkey,
					fields: {
						...fields,
						// The WebAuthn spec requires this, and the plugin's own index does not enforce it.
						// Sign-in finds a passkey by this alone.
						credentialID: { ...fields.credentialID, unique: true },
					},
				},
			},
		},
		passkeyRules(db, githubSignIn, passkeyHandleSecret),
	];
}

function passkeyRules(
	db: Database,
	githubSignIn: boolean,
	passkeyHandleSecret: string | undefined,
) {
	// A password is an account row too. A GitHub link only counts where GitHub sign-in is on.
	const accountsThatSignIn = githubSignIn ? ["credential", "github"] : ["credential"];

	return {
		id: "passkey-rules",
		endpoints: {
			removePasskey: createAuthEndpoint(
				REMOVE,
				{
					method: "POST",
					body: object({ id: string() }),
					// As recent a sign-in as adding one takes — or a confirmation within its window,
					// which is proof of the same kind. A hook below also asks that the sign-in showed
					// two factors.
					use: [freshOrConfirmed()],
				},
				async (ctx) => {
					const { id } = ctx.body;
					const userId = ctx.context.session.user.id;
					const otherPasskeys = db
						.select({ id: schema.passkey.id })
						.from(schema.passkey)
						.where(and(eq(schema.passkey.userId, userId), ne(schema.passkey.id, id)));
					const accounts = db
						.select({ id: schema.account.id })
						.from(schema.account)
						.where(
							and(
								eq(schema.account.userId, userId),
								inArray(schema.account.providerId, accountsThatSignIn),
							),
						);
					// One statement, so that two removals at once cannot each count on the other's passkey.
					const removed = await db
						.delete(schema.passkey)
						.where(
							and(
								eq(schema.passkey.id, id),
								eq(schema.passkey.userId, userId),
								or(exists(otherPasskeys), exists(accounts)),
							),
						)
						.returning({ id: schema.passkey.id });
					if (removed.length > 0) return ctx.json({ status: true });

					const [kept] = await db
						.select({ id: schema.passkey.id })
						.from(schema.passkey)
						.where(and(eq(schema.passkey.id, id), eq(schema.passkey.userId, userId)));
					throw kept
						? APIError.from("BAD_REQUEST", LAST_WAY)
						: APIError.from("NOT_FOUND", NOT_FOUND);
				},
			),
		},
		hooks: {
			before: [
				{
					// What the plugin's own middlewares asked before they came off: a signed-in person,
					// whose sign-in is recent — or whose confirmation within its window is, which the
					// same proof serves. Before the factor gate below, so that nobody can tell which
					// refusal a session without either would have met.
					matcher: (ctx) => ctx.path === REGISTER_OPTIONS || ctx.path === VERIFY_REGISTRATION,
					handler: createAuthMiddleware(async (ctx) => {
						// Not the middleware itself: a hook that returns anything answers the request with
						// it then and there, and the endpoint never runs.
						await requireFreshOrConfirmed(ctx);
					}),
				},
				{
					// Both steps, so that a ceremony begun by a session that showed two factors cannot be
					// finished by one that did not.
					matcher: (ctx) => ctx.path === REGISTER_OPTIONS || ctx.path === VERIFY_REGISTRATION,
					handler: createAuthMiddleware(async (ctx) => {
						// A passkey passes a workspace's rule on two-factor sign-in by itself. Someone who
						// holds one of a person's factors, such as their GitHub account, could otherwise add
						// their own and be both. A first one is taken on trust: see `another-factor.ts`.
						const has = await factorsBehindOneFactorOrConfirmed(db, ctx);
						if (has?.authenticator || has?.passkey) {
							throw APIError.from("FORBIDDEN", TWO_FACTORS_TO_ADD_A_PASSKEY);
						}
					}),
				},
				{
					matcher: (ctx) => ctx.path === REMOVE,
					handler: createAuthMiddleware(async (ctx) => {
						// Whoever holds only a person's password or GitHub account could otherwise remove
						// their passkey, be left with an account that has no second factor, and enrol their
						// own on trust. Any passkey, not only the last: a session with one factor takes no
						// second factor away. Renaming one takes nothing away, and is not held to this.
						const has = await factorsBehindOneFactorOrConfirmed(db, ctx);
						if (has?.passkey) throw APIError.from("FORBIDDEN", TWO_FACTORS_TO_REMOVE_A_PASSKEY);
					}),
				},
				{
					matcher: (ctx) => ctx.path === RENAME || ctx.path === VERIFY_REGISTRATION,
					handler: createAuthMiddleware(async (ctx) => {
						const name = ctx.body?.name;
						if (name !== undefined && !v.is(passkeyName, name)) {
							// Someone who cleared the field has not gone over any limit.
							const tooLong = typeof name === "string" && name.trim().length > 0;
							throw APIError.from(
								"BAD_REQUEST",
								tooLong ? INVALID_NAME : { ...INVALID_NAME, message: "Enter a name." },
							);
						}
						// Adding a passkey takes a recent sign-in, and this would make the session recent
						// again for whoever holds it.
						if (ctx.body?.createSession) {
							throw APIError.from("BAD_REQUEST", {
								code: "SESSION_NOT_OFFERED",
								message: "Adding a passkey does not sign anyone in.",
							});
						}
					}),
				},
			],
			after: [
				{
					// The plugin generates a random handle and never stores it. Give the authenticator
					// the account's keyed handle so confirmation can verify what comes back.
					matcher: (ctx) => ctx.path === REGISTER_OPTIONS,
					handler: createAuthMiddleware(async (ctx) => {
						const returned = ctx.context.returned;
						if (
							!returned ||
							typeof returned !== "object" ||
							isAPIError(returned) ||
							typeof (returned as { user?: { id?: unknown } }).user?.id !== "string"
						) {
							return;
						}
						const session = await getSessionFromCtx(ctx);
						if (!session) {
							throw APIError.from("UNAUTHORIZED", {
								code: "UNAUTHORIZED",
								message: "Unauthorized",
							});
						}
						if (!hasPasskeyHandleSecret(passkeyHandleSecret)) {
							throw APIError.from("INTERNAL_SERVER_ERROR", {
								code: "PASSKEY_HANDLE_UNCONFIGURED",
								message: "Passkey registration requires a configured handle secret.",
							});
						}
						const options = returned as { user: { id: string } & Record<string, unknown> };
						// The middleware wrapper puts a plain return into `{ headers, response }`
						// itself: returning the shape runAfterHooks expects directly would nest it.
						return {
							...options,
							user: {
								...options.user,
								id: passkeyUserHandle(session.user.id, passkeyHandleSecret),
							},
						};
					}),
				},
			],
		},
		rateLimit: [
			{
				// Every visit to the sign-in page asks for options, for the browser to offer a passkey.
				pathMatcher: (path: string) => path === AUTHENTICATE_OPTIONS,
				window: 60,
				max: 60,
			},
			{
				pathMatcher: (path: string) => path === VERIFY_AUTHENTICATION,
				window: 60,
				max: 30,
			},
			{
				pathMatcher: (path: string) =>
					path === REGISTER_OPTIONS ||
					path === VERIFY_REGISTRATION ||
					path === RENAME ||
					path === REMOVE,
				window: 60,
				max: 20,
			},
		],
	} satisfies BetterAuthPlugin;
}
