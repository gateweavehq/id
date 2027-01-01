import { env, waitUntil } from "cloudflare:workers";
import { hasTurnstileTestKey } from "#/lib/turnstile-test-keys";
import { createDb } from "../db";
import { mailer } from "../email";
import { legalLinks } from "../legal";
import { loseLogout, queueAccountLogout, queueLogout, refusedLogout } from "../logouts";
import {
	allowConfirmationTry,
	allowEmailChange,
	allowInvitation,
	allowPasswordTry,
	allowSignUpCode,
	allowSpentTriesEmail,
	authRateLimits,
	firstUseOfCode,
} from "../rate-limit";
import { createAuth } from "./config";
import { hasPasskeyHandleSecret } from "./user-handle";

export const db = createDb(env.DB);

const baseURL = env.BETTER_AUTH_URL || undefined;

/**
 * The issuer is permanent and apps compare it, so it comes from settings and never from a request's
 * Host header, which whoever sends the request controls. Both values have to be set on purpose, so
 * a deployment that has not set them up has no provider rather than a wrong one.
 */
const oidc =
	baseURL && env.OIDC_PAIRWISE_SECRET
		? {
				issuer: new URL(baseURL).origin,
				pairwiseSecret: env.OIDC_PAIRWISE_SECRET,
				machineClients: env.OIDC_MACHINE_CLIENTS === "1",
				signedOut: queueAccountLogout,
				undelivered: queueLogout,
				refused: refusedLogout,
				lost: loseLogout,
			}
		: undefined;

let instance: ReturnType<typeof buildAuth> | undefined;

/**
 * The isolate's one Better Auth instance, built on first use. Better Auth starts resolving its
 * context as soon as it is created, and workerd forbids I/O in global scope, so a plugin that
 * touches the database while doing so would log an error on every cold start.
 */
export function getAuth() {
	instance ??= buildAuth();
	return instance;
}

/**
 * Turnstile needs both keys, so one without the other leaves it off everywhere at once. In
 * Gateweave's production a published test key is never a partial configuration: the Worker refuses
 * to run, and the production smoke test fails the deploy that put it there.
 */
if (
	env.GATEWEAVE_ENVIRONMENT === "cloud" &&
	hasTurnstileTestKey(env.TURNSTILE_SITE_KEY, env.TURNSTILE_SECRET_KEY)
) {
	throw new Error("Turnstile test keys cannot run in production");
}
const turnstile =
	env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY
		? { siteKey: env.TURNSTILE_SITE_KEY, secretKey: env.TURNSTILE_SECRET_KEY }
		: undefined;

function buildAuth() {
	return createAuth({
		db,
		secret: env.BETTER_AUTH_SECRET,
		passkeyHandleSecret: env.PASSKEY_HANDLE_SECRET,
		baseURL,
		// A deployed Worker answers over HTTPS. Local dev has no certificate.
		secureCookies: !baseURL && !import.meta.env.DEV,
		github:
			env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
				? { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }
				: undefined,
		mailer,
		reach: legalLinks()?.notice,
		runInBackground: waitUntil,
		rateLimitStorage: authRateLimits,
		allowSignUpCode,
		firstUseOfCode,
		allowInvitation,
		allowPasswordTry,
		allowConfirmationTry,
		allowEmailChange,
		allowSpentTriesEmail,
		turnstileSecretKey: turnstile?.secretKey,
		turnstileTestMode:
			env.GATEWEAVE_ENVIRONMENT !== "cloud" &&
			(import.meta.env.DEV || env.TURNSTILE_TEST_MODE === "1"),
		// Only the browser tests' build defines it (vite.config.ts); in any other build it is undefined.
		turnstileTestVerifyURL: import.meta.env.ID_E2E_TURNSTILE_VERIFY_URL,
		checkBreachedPasswords: env.CHECK_BREACHED_PASSWORDS === "1",
		oidc,
	});
}

export const oidcEnabled = Boolean(oidc);

export const machineClientsEnabled = Boolean(oidc?.machineClients);

export const passkeysEnabled = Boolean(baseURL);

/**
 * Adding a passkey, or confirming with one, needs the handle secret too. Signing in with a passkey
 * made before the secret existed does not, so a deployment without it still signs those people in.
 */
export const passkeyRegistrationEnabled =
	passkeysEnabled && hasPasskeyHandleSecret(env.PASSKEY_HANDLE_SECRET);

export const githubEnabled = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);

export const emailEnabled = Boolean(mailer);

export const turnstileSiteKey = turnstile?.siteKey;
