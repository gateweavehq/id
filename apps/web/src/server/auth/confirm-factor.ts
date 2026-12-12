import {
	generateAuthenticationOptions,
	verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { symmetricDecrypt } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../db";
import { schema } from "../db";
import { type RecordEvent, whereFrom } from "./audit";
import { sessionOf } from "./session-of";

// "Confirming a second factor in place" in docs/architecture.md. Someone signed in with one factor
// can reach the account page but used to have to sign in again to manage their passkey or
// authenticator. These endpoints let them show a factor they already have, in the session they
// already hold, and for ten minutes afterwards the few paths that manage those factors treat the
// session as if it had shown two. Nothing else changes: how the session was made stays what it was,
// a workspace's rule on two-factor sign-in still goes by that, and no other freshness check moves.

/** How long a confirmation holds, fixed here so no request can ask for another. Using it does not extend it. */
export const CONFIRMATION_WINDOW_MS = 10 * 60 * 1000;

/** How long a passkey's challenge stays good: long enough to reach for a key, no longer. */
const CHALLENGE_MS = 5 * 60 * 1000;

const PASSKEY_OPTIONS = "/account/confirm-factor/passkey-options";
const VERIFY_PASSKEY = "/account/confirm-factor/passkey";
const VERIFY_TOTP = "/account/confirm-factor/totp";

/**
 * One answer for everything that did not confirm, so which factor a person has, whether their
 * code was close, and whether a challenge existed are all the same answer.
 */
const COULD_NOT_CONFIRM = {
	code: "CONFIRMATION_FAILED",
	message: "That could not be confirmed. Try again, or sign in again instead.",
};

const CONFIRMED = { code: "CONFIRMED", message: "Confirmed." };

/** The session column these endpoints alone may write. `input: false`, as `signInMethod` is. */
export const FACTOR_CONFIRMED_FIELD = {
	factorConfirmedAt: { type: "date", required: false, input: false },
} as const;

/** The identifier a session's passkey challenge is stored under. Only that session can spend it. */
function challengeIdentifier(sessionId: string): string {
	return `confirm-passkey:${sessionId}`;
}

/**
 * The session's confirmation, read from the database row rather than what the request carries:
/**
 * The confirmation this session holds, or nothing when its ten minutes have ended. Read straight
 * from the session object: nothing here stores sessions in cookies (`cookieCache` is never set),
 * so what the session resolution hands over is the database row itself, freshly read — exactly
 * what the gates are asked to read, at the cost of no second query.
 */
export function confirmationOf(
	session: { session: Record<string, unknown> },
	at = Date.now(),
): Date | null {
	const confirmed = session.session["factorConfirmedAt"];
	if (confirmed == null) return null;
	const when = new Date(confirmed as string | number | Date).getTime();
	return Number.isFinite(when) && at - when < CONFIRMATION_WINDOW_MS && when <= at
		? new Date(when)
		: null;
}

/** Whether this request's session holds a confirmation that has not ended. Throws only as a read does. */
export async function isConfirmed(ctx: GenericEndpointContext): Promise<boolean> {
	const session = await sessionOf(ctx);
	if (!session) return false;
	return confirmationOf(session) !== null;
}

async function markConfirmed(db: Database, sessionId: string): Promise<void> {
	await db
		.update(schema.session)
		.set({ factorConfirmedAt: new Date() })
		.where(eq(schema.session.id, sessionId))
		.run();
}

export interface ConfirmFactorSettings {
	db: Database;
	record: RecordEvent;
	/** Whether someone signed in as this person may try to confirm again. Unlimited without it. */
	allowTry?: ((userId: string) => Promise<boolean>) | undefined;
	/** Whether an authenticator's code is being offered for the first time. Unchecked without it. */
	firstUseOfCode: ((key: string) => Promise<boolean>) | undefined;
	/** Where ID is served: the passkey's relying party is its host, as registration binds it. */
	baseURL: string;
}

/**
 * The ceremony by which a session that showed one factor shows a second one it already has.
 *
 * Nothing here creates, replaces or rotates a session, and nothing here sends a cookie: the
 * sign-in paths stay the only way a session is made, so a confirmation can never be a way around
 * a workspace's rule on how a sign-in went. What a confirmation buys is narrow, and listed in
 * `another-factor.ts` and `passkeys.ts` at the paths it opens.
 */
export function confirmFactor({
	db,
	record,
	allowTry,
	firstUseOfCode,
	baseURL,
}: ConfirmFactorSettings) {
	const { hostname, origin } = new URL(baseURL);

	/** One refusal for every failure, written with the factor that was offered. */
	function failed(ctx: GenericEndpointContext, userId: string, detail: "totp" | "passkey"): never {
		record("factor_confirm_failed", { userId, detail, ...whereFrom(ctx.headers) });
		throw APIError.from("UNAUTHORIZED", COULD_NOT_CONFIRM);
	}

	/**
	 * The per-person allowance, spent before anything is checked, because spending it after would
	 * let requests sent together all through. Shared by both factors: guesses at either are guesses
	 * at the account. When there is no session the endpoint's own refusal comes first.
	 */
	async function allowance(userId: string): Promise<boolean> {
		return allowTry === undefined || (await allowTry(userId));
	}

	return {
		id: "confirm-factor",
		endpoints: {
			confirmFactorPasskeyOptions: createAuthEndpoint(
				PASSKEY_OPTIONS,
				{ method: "POST", use: [sessionMiddleware] },
				async (ctx) => {
					const { session, user } = ctx.context.session;
					if (!(await allowance(user.id))) {
						throw APIError.from("TOO_MANY_REQUESTS", {
							code: "TOO_MANY_CONFIRMATION_TRIES",
							message: "Too many tries lately. Try again later, or sign in again instead.",
						});
					}
					const passkey = await db
						.select({ id: schema.passkey.id })
						.from(schema.passkey)
						.where(eq(schema.passkey.userId, user.id))
						.limit(1)
						.get();
					if (!passkey) throw APIError.from("UNAUTHORIZED", COULD_NOT_CONFIRM);
					// Discoverable credentials only: naming this person's passkeys here would tell whoever
					// holds the cookie exactly which credential ids exist, and the ceremony does not need them.
					const options = await generateAuthenticationOptions({
						rpID: hostname,
						userVerification: "required",
						allowCredentials: [],
					});
					await ctx.context.internalAdapter.createVerificationValue({
						identifier: challengeIdentifier(session.id),
						value: JSON.stringify({ type: "confirmation", expectedChallenge: options.challenge }),
						expiresAt: new Date(Date.now() + CHALLENGE_MS),
					});
					return ctx.json(options);
				},
			),
			confirmFactorPasskey: createAuthEndpoint(
				VERIFY_PASSKEY,
				{
					method: "POST",
					body: z.object({ response: z.record(z.any(), z.any()) }),
					use: [sessionMiddleware],
				},
				async (ctx) => {
					const { session, user } = ctx.context.session;
					if (!(await allowance(user.id))) {
						throw APIError.from("TOO_MANY_REQUESTS", {
							code: "TOO_MANY_CONFIRMATION_TRIES",
							message: "Too many tries lately. Try again later, or sign in again instead.",
						});
					}
					// Consumed whatever happens next: one challenge is one ceremony, so a answer signed
					// once can never be offered again, and a second request cannot race the first.
					const stored = await ctx.context.internalAdapter.consumeVerificationValue(
						challengeIdentifier(session.id),
					);
					if (!stored || stored.expiresAt < new Date()) failed(ctx, user.id, "passkey");
					let expectedChallenge = "";
					try {
						const parsed = JSON.parse(stored?.value ?? "");
						if (parsed?.type !== "confirmation" || typeof parsed?.expectedChallenge !== "string") {
							throw new Error("not a confirmation challenge");
						}
						expectedChallenge = parsed.expectedChallenge;
					} catch {
						failed(ctx, user.id, "passkey");
					}
					const resp = ctx.body.response as {
						id?: string;
						response?: { userHandle?: string | null };
					};
					if (typeof resp?.id !== "string") failed(ctx, user.id, "passkey");
					const passkey = await ctx.context.adapter.findOne({
						model: "passkey",
						where: [{ field: "credentialID", value: resp.id }],
					});
					// The credential must be this person's own: another account's passkey, however well it
					// signs, is not their factor. The user handle the authenticator returns is who it was
					// registered to, so that has to be them as well.
					if (!passkey || (passkey as { userId?: string }).userId !== user.id) {
						failed(ctx, user.id, "passkey");
					}
					const handle = resp.response?.userHandle;
					const handleMatches =
						typeof handle === "string" &&
						(handle === user.id ||
							handle === base64UrlOf(user.id) ||
							base64UrlDecode(handle) === user.id);
					if (!handleMatches) failed(ctx, user.id, "passkey");
					try {
						const verification = await verifyAuthenticationResponse({
							response: resp as never,
							expectedChallenge,
							expectedOrigin: origin,
							expectedRPID: hostname,
							credential: {
								id: (passkey as { credentialID: string }).credentialID,
								publicKey: base64UrlBytes((passkey as { publicKey: string }).publicKey),
								counter: (passkey as { counter: number }).counter,
								transports: (passkey as { transports?: string }).transports?.split(","),
							} as never,
							requireUserVerification: true,
						});
						if (!verification.verified) failed(ctx, user.id, "passkey");
						await ctx.context.adapter.update({
							model: "passkey",
							where: [{ field: "id", value: (passkey as { id: string }).id }],
							update: { counter: verification.authenticationInfo.newCounter },
						});
					} catch (error) {
						if (error instanceof APIError) throw error;
						failed(ctx, user.id, "passkey");
					}
					await markConfirmed(db, session.id);
					record("factor_confirmed", {
						userId: user.id,
						detail: "passkey",
						...whereFrom(ctx.headers),
					});
					return ctx.json({ status: true });
				},
			),
			confirmFactorTotp: createAuthEndpoint(
				VERIFY_TOTP,
				{
					method: "POST",
					body: z.object({ code: z.string() }),
					use: [sessionMiddleware],
				},
				async (ctx) => {
					const { session, user } = ctx.context.session;
					if (!(await allowance(user.id))) {
						throw APIError.from("TOO_MANY_REQUESTS", {
							code: "TOO_MANY_CONFIRMATION_TRIES",
							message: "Too many tries lately. Try again later, or sign in again instead.",
						});
					}
					const code = ctx.body.code;
					if (!/^\d{6}$/.test(code)) failed(ctx, user.id, "totp");
					// Claimed before it is checked, as at sign-in: checking first would let two requests
					// with one code both through. A wrong code claimed this way harms nothing, and a code
					// that was right once is not right again within its ninety seconds.
					if (firstUseOfCode && !(await firstUseOfCode(`${user.id}:${code}`))) {
						failed(ctx, user.id, "totp");
					}
					const [person, twoFactor] = await Promise.all([
						db
							.select({ twoFactorEnabled: schema.user.twoFactorEnabled })
							.from(schema.user)
							.where(eq(schema.user.id, user.id))
							.get(),
						ctx.context.adapter.findOne({
							model: "twoFactor",
							where: [{ field: "userId", value: user.id }],
						}),
					]);
					// Only a factor that is actually on can confirm: an abandoned secret from before
					// two-factor was turned off is nothing anyone should still be able to show.
					if (person?.twoFactorEnabled !== true || !twoFactor) failed(ctx, user.id, "totp");
					let valid = false;
					try {
						const secret = await decryptTotp(
							ctx.context.secretConfig,
							(twoFactor as { secret: string }).secret,
						);
						valid = await totpMatches(secret, code);
					} catch {
						valid = false;
					}
					if (!valid) failed(ctx, user.id, "totp");
					await markConfirmed(db, session.id);
					record("factor_confirmed", {
						userId: user.id,
						detail: "totp",
						...whereFrom(ctx.headers),
					});
					return ctx.json({ status: true });
				},
			),
		},
		rateLimit: [
			{
				pathMatcher: (path: string) => path === VERIFY_PASSKEY || path === VERIFY_TOTP,
				window: 60,
				max: 10,
			},
			{
				pathMatcher: (path: string) => path === PASSKEY_OPTIONS,
				window: 60,
				max: 20,
			},
		],
	} satisfies BetterAuthPlugin;
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32, uppercase without padding, which is all a TOTP secret is ever written in. */
function fromBase32(text: string): Uint8Array {
	let bits = "";
	for (const letter of text.toUpperCase().replace(/=+$/, "")) {
		const value = BASE32_ALPHABET.indexOf(letter);
		if (value < 0) throw new Error("not base32");
		bits += value.toString(2).padStart(5, "0");
	}
	const bytes: number[] = [];
	for (let at = 0; at + 8 <= bits.length; at += 8) {
		bytes.push(Number.parseInt(bits.slice(at, at + 8), 2));
	}
	return new Uint8Array(bytes);
}

/** The secret as the authenticator computes with it, as the two-factor plugin stores it. */
async function decryptTotp(key: unknown, data: string): Promise<string | Uint8Array> {
	const secret = await symmetricDecrypt({ key: key as never, data });
	if (!secret.startsWith("base32:")) return secret;
	return fromBase32(secret.slice(7));
}

/**
 * Whether the code is this secret's code now or at one step either side, which is how long the
 * plugin at sign-in holds a code good for. HMAC-SHA1 in Web Crypto, RFC 6238 as the test's
 * authenticator reads it, so what the account page accepts is what the sign-in accepts.
 */
export async function totpMatches(
	secret: string | Uint8Array,
	code: string,
	at = Date.now(),
): Promise<boolean> {
	const keyBytes = typeof secret === "string" ? new TextEncoder().encode(secret) : secret;
	for (const steps of [-1, 0, 1]) {
		const counter = new ArrayBuffer(8);
		new DataView(counter).setBigUint64(0, BigInt(Math.floor(at / 1000 / 30) + steps));
		const key = await crypto.subtle.importKey(
			"raw",
			keyBytes as BufferSource,
			{ name: "HMAC", hash: "SHA-1" },
			false,
			["sign"],
		);
		const hash = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
		const offset = (hash[hash.length - 1] ?? 0) & 0xf;
		const value =
			(((hash[offset] ?? 0) & 0x7f) << 24) |
			(((hash[offset + 1] ?? 0) & 0xff) << 16) |
			(((hash[offset + 2] ?? 0) & 0xff) << 8) |
			((hash[offset + 3] ?? 0) & 0xff);
		if (String(value % 1_000_000).padStart(6, "0") === code) return true;
	}
	return false;
}

function base64UrlOf(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlDecode(text: string): string {
	try {
		const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
		return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
	} catch {
		return "";
	}
}

function base64UrlBytes(text: string): Uint8Array {
	const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
	return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export { CONFIRMED as CONFIRM_FACTOR_OK, COULD_NOT_CONFIRM };
