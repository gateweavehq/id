import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint, freshSessionMiddleware } from "better-auth/api";
import { and, eq, gt, isNull, like, ne, or, sql } from "drizzle-orm";
import * as v from "valibot";
import { email as emailSchema, strictObject, string } from "#/lib/schema";
import type { Database } from "../db";
import { schema } from "../db";
import type { Mailer } from "../email/mailer";
import {
	emailChangeAskedEmail,
	emailChangeCodeEmail,
	emailChangedEmail,
	emailChangeTakenEmail,
} from "../email/templates";
import { preferredLanguage } from "../preferred-language";
import { secondFactorsOf } from "./another-factor";
import { type RecordEvent, whereFrom } from "./audit";
import { confirmationOf } from "./confirm-factor";
import { RESET_STORED_PREFIX } from "./deployment";
import { ownPasswordField, requireOwnPassword } from "./own-password";
import { noStore, parseBody } from "./workspace-access";

// "Changing the email address" in docs/architecture.md. The account keeps its old address until a
// code sent to the new one comes back, in the session that asked. Better Auth's own change-email
// paths stay closed: a session or a mailbox alone would be enough for them.

export const REQUEST_EMAIL_CHANGE = "/account/email/request";
const CONFIRM_EMAIL_CHANGE = "/account/email/confirm";

const CODE_LIFETIME_MS = 10 * 60 * 1000;
const CODE_TRIES = 3;

const CONFIRM_FIRST = {
	code: "CONFIRM_FIRST",
	message: "Confirm it is you with a passkey or an authenticator code, then try again.",
};

/** The same words as for a sign-up code, whatever was wrong with it. */
const WRONG_CODE = {
	code: "INVALID_OTP",
	message: "That code is wrong or has expired. Check it, or ask for a new one.",
};

const address = emailSchema();

/** One change at a time per account: asking again replaces the last one, and its code. */
const identifierFor = (userId: string) => `email-change:${userId}`;

const pending = v.object({
	email: v.string(),
	hash: v.string(),
	sessionId: v.string(),
	tries: v.number(),
});

/** Keyed, so that the database alone does not give the code away, and bound to account and address. */
async function hashOfCode(secret: string, userId: string, email: string, code: string) {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signed = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(JSON.stringify(["email-change", userId, email, code])),
	);
	return Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newCode(): string {
	// The top of the range is dropped, so that every code is as likely as any other.
	const limit = 4_294_000_000;
	const [value = limit] = crypto.getRandomValues(new Uint32Array(1));
	return value < limit ? String(value % 1_000_000).padStart(6, "0") : newCode();
}

export interface EmailChangeSettings {
	db: Database;
	mailer: Mailer;
	/** Where whoever runs this server can be reached, for the emails that say to tell them. */
	reach?: string | undefined;
	record: RecordEvent;
	/** Whether this person may ask for another change now. Unlimited without it. */
	allow: ((userId: string) => Promise<boolean>) | undefined;
}

export function emailChange({ db, mailer, record, allow, reach }: EmailChangeSettings) {
	/**
	 * A stolen cookie must not be able to move an account: whoever has a second factor shows one in
	 * this session, however the session was made, within the ten minutes a confirmation holds.
	 */
	async function requireConfirmation(
		userId: string,
		session: { session: Record<string, unknown> },
	) {
		const factors = await secondFactorsOf(db, userId);
		if ((factors.authenticator || factors.passkey) && confirmationOf(session) === null) {
			throw APIError.from("FORBIDDEN", CONFIRM_FIRST);
		}
	}

	/** After the response where that can be, and never a reason for it to fail. */
	async function send(ctx: GenericEndpointContext, email: Parameters<Mailer["send"]>[0]) {
		const sent = mailer.send(email).catch((error: unknown) => {
			const kind = error instanceof Error ? error.name : "unknown";
			console.warn(`could not send an email about a changed address: ${kind}`);
		});
		await ctx.context.runInBackgroundOrAwait(sent);
	}

	return {
		id: "email-change",
		endpoints: {
			requestEmailChange: createAuthEndpoint(
				REQUEST_EMAIL_CHANGE,
				{ method: "POST", use: [freshSessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { user, session } = ctx.context.session;
					const body = parseBody(
						strictObject({ email: string(), password: ownPasswordField(ctx) }),
						ctx.body,
					);
					await requireConfirmation(user.id, ctx.context.session);
					await requireOwnPassword(ctx, user.id, body.password);

					// Lowercased first and checked second, as at sign-up.
					const parsed = v.safeParse(address, body.email.toLowerCase());
					if (!parsed.success) {
						throw APIError.from("BAD_REQUEST", {
							code: "INVALID_EMAIL",
							message: "Enter an email address.",
						});
					}
					const email = parsed.output;
					if (email === user.email) {
						throw APIError.from("BAD_REQUEST", {
							code: "SAME_ADDRESS",
							message: "That is already your address.",
						});
					}
					if (allow && !(await allow(user.id))) {
						throw APIError.from("TOO_MANY_REQUESTS", {
							code: "TOO_MANY_EMAIL_CHANGES",
							message: "Too many changes of address asked for lately. Try again later.",
						});
					}

					// An address with an account is stored like any other, under a code nobody is sent, so
					// that what follows looks the same. Only its owner hears, by email.
					const taken = await ctx.context.internalAdapter.findUserByEmail(email);
					const code = newCode();
					const identifier = identifierFor(user.id);
					const value: v.InferOutput<typeof pending> = {
						email,
						hash: await hashOfCode(ctx.context.secret, user.id, email, code),
						sessionId: session.id,
						tries: 0,
					};
					await db.batch([
						db.delete(schema.verification).where(eq(schema.verification.identifier, identifier)),
						db.insert(schema.verification).values({
							id: crypto.randomUUID(),
							identifier,
							value: JSON.stringify(value),
							expiresAt: new Date(Date.now() + CODE_LIFETIME_MS),
						}),
					]);

					const language = preferredLanguage(ctx.headers?.get("accept-language"));
					await send(ctx, {
						to: user.email,
						notice: true,
						...emailChangeAskedEmail({
							from: user.email,
							to: email,
							server: ctx.context.baseURL,
							language,
							reach,
						}),
					});
					await send(
						ctx,
						taken
							? { to: email, ...emailChangeTakenEmail({ server: ctx.context.baseURL, language }) }
							: {
									to: email,
									code: true,
									...emailChangeCodeEmail({
										code,
										minutes: CODE_LIFETIME_MS / 60_000,
										email,
										language,
									}),
								},
					);
					record("email_change_asked", {
						userId: user.id,
						detail: email,
						...whereFrom(ctx.headers),
					});
					return ctx.json({ status: true });
				},
			),

			confirmEmailChange: createAuthEndpoint(
				CONFIRM_EMAIL_CHANGE,
				{ method: "POST", use: [freshSessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { user, session } = ctx.context.session;
					const body = parseBody(strictObject({ code: string() }), ctx.body);
					await requireConfirmation(user.id, ctx.context.session);

					// The try is counted by the statement that reads the code, before anything is compared,
					// so requests sent together cannot have more than three between them.
					const { verification } = schema;
					const row = await db
						.update(verification)
						.set({
							value: sql`json_set(${verification.value}, '$.tries', json_extract(${verification.value}, '$.tries') + 1)`,
						})
						.where(
							and(
								eq(verification.identifier, identifierFor(user.id)),
								gt(verification.expiresAt, new Date()),
								sql`json_extract(${verification.value}, '$.tries') < ${CODE_TRIES}`,
								sql`json_extract(${verification.value}, '$.sessionId') = ${session.id}`,
							),
						)
						.returning({ id: verification.id, value: verification.value })
						.get();
					if (!row) throw APIError.from("BAD_REQUEST", WRONG_CODE);
					const { email, hash } = v.parse(pending, JSON.parse(row.value));
					if ((await hashOfCode(ctx.context.secret, user.id, email, body.code)) !== hash) {
						throw APIError.from("BAD_REQUEST", WRONG_CODE);
					}

					// One batch: the address moves only while this code is still the pending one and nobody
					// has the address, the code is spent with it, and so are the reset links, which were
					// sent to the mailbox the account is leaving. What apps hold from other sessions ends
					// in it too: the code cannot be used again to finish that.
					const { oauthAccessToken, oauthRefreshToken } = schema;
					const movedNow = sql`EXISTS (SELECT 1 FROM user WHERE id = ${user.id} AND email = ${email})`;
					const notThisSession = (table: typeof oauthAccessToken | typeof oauthRefreshToken) =>
						and(
							eq(table.userId, user.id),
							or(isNull(table.sessionId), ne(table.sessionId, session.id)),
						);
					const [moved] = await db.batch([
						db
							.update(schema.user)
							.set({ email, emailVerified: true })
							.where(
								and(
									eq(schema.user.id, user.id),
									eq(schema.user.email, user.email),
									sql`EXISTS (SELECT 1 FROM verification WHERE id = ${row.id})`,
									sql`NOT EXISTS (SELECT 1 FROM user AS other WHERE other.email = ${email})`,
								),
							)
							.returning({ id: schema.user.id }),
						db.delete(verification).where(eq(verification.id, row.id)),
						db
							.delete(verification)
							.where(
								and(
									like(verification.identifier, `${RESET_STORED_PREFIX}%`),
									eq(verification.value, user.id),
								),
							),
						db
							.update(oauthAccessToken)
							.set({ revoked: new Date() })
							.where(
								and(notThisSession(oauthAccessToken), isNull(oauthAccessToken.revoked), movedNow),
							),
						// Expired here and deleted below: ending a session still has to find in them which
						// apps to tell, and an expired one that comes back is only refused.
						db
							.update(oauthRefreshToken)
							.set({ expiresAt: new Date(0) })
							.where(and(notThisSession(oauthRefreshToken), movedNow)),
					]);
					if (moved.length === 0) throw APIError.from("BAD_REQUEST", WRONG_CODE);

					record("email_changed", {
						userId: user.id,
						detail: `${user.email} to ${email}`,
						...whereFrom(ctx.headers),
					});
					// The old mailbox hears before anything else can stop.
					await send(ctx, {
						to: user.email,
						notice: true,
						...emailChangedEmail({
							from: user.email,
							to: email,
							server: ctx.context.baseURL,
							language: preferredLanguage(ctx.headers?.get("accept-language")),
							reach,
						}),
					});

					// Every other session ends, through the adapter so that the apps are told.
					const sessions = await ctx.context.internalAdapter.listSessions(user.id);
					const others = sessions.filter(({ id }) => id !== session.id).map(({ token }) => token);
					if (others.length > 0) await ctx.context.internalAdapter.deleteSessions(others);
					// Deleted, not marked as revoked, as revokeAppTokens does: the provider takes a revoked
					// refresh token that comes back for a stolen one and ends every token the person has in
					// that app, this browser's among them.
					await db.delete(oauthRefreshToken).where(notThisSession(oauthRefreshToken)).run();

					return ctx.json({ status: true });
				},
			),
		},
		rateLimit: [
			{ pathMatcher: (path: string) => path === REQUEST_EMAIL_CHANGE, window: 60, max: 5 },
			{ pathMatcher: (path: string) => path === CONFIRM_EMAIL_CHANGE, window: 60, max: 10 },
		],
	} satisfies BetterAuthPlugin;
}
