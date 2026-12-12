// Optional configuration. Required secrets are declared under `secrets.required` in
// wrangler.jsonc, which is what `wrangler types` generates the rest of `Cloudflare.Env` from.
declare namespace Cloudflare {
	interface Env {
		/**
		 * Public URL of the app. Inferred from the request when unset. Its origin is the OIDC issuer,
		 * which apps compare, so it cannot change once any app signs anyone in.
		 */
		BETTER_AUTH_URL?: string;
		/**
		 * Gives each app its own id for each person, so that two apps cannot match up their users.
		 * With BETTER_AUTH_URL it turns on the OIDC provider. At least 32 characters. Rotating it
		 * gives everybody a new id in every app, so it is generated once and kept for good.
		 */
		OIDC_PAIRWISE_SECRET?: string;
		/** Keys the WebAuthn user handle for registration and in-place confirmation. */
		PASSKEY_HANDLE_SECRET?: string;
		/** `"1"` turns on machine clients with the OIDC provider. Without it they do not exist. */
		OIDC_MACHINE_CLIENTS?: string;
		GITHUB_CLIENT_ID?: string;
		GITHUB_CLIENT_SECRET?: string;
		/**
		 * Who email comes from, such as `Gateweave ID <id@example.com>`. The domain must be
		 * onboarded to Cloudflare Email Sending. Email is off when unset: there are no sign-up codes
		 * and no password reset, and the owner claims the server and hands out invitation links.
		 */
		EMAIL_FROM?: string;
		/**
		 * Cloudflare Turnstile, in front of sending email and password sign-in. Both or it stays off.
		 * Set both on a deployment open to the internet.
		 */
		TURNSTILE_SITE_KEY?: string;
		TURNSTILE_SECRET_KEY?: string;
		/** `"1"` deliberately marks a test environment for Cloudflare's always-pass test pair. */
		TURNSTILE_TEST_MODE?: string;
		GATEWEAVE_ENVIRONMENT?: string;
		/**
		 * `"1"` refuses passwords known from breaches. This sends the first five characters of a
		 * password's SHA-1 to Have I Been Pwned, so a deployment has to choose it.
		 */
		CHECK_BREACHED_PASSWORDS?: string;
		/**
		 * The addresses of this deployment's legal pages, linked from the sign-in pages, the page that
		 * asks to allow an app, and the account and workspace pages. Each is left out when unset, or
		 * when it is not an http(s) address.
		 */
		LEGAL_NOTICE_URL?: string;
		PRIVACY_POLICY_URL?: string;
		TERMS_URL?: string;
		/**
		 * An https address where someone can ask for an account while sign-up is closed. The sign-up and
		 * sign-in pages then show "Ask for access", linking to it. Left out when unset or not https.
		 */
		SIGN_UP_REQUEST_URL?: string;
		/**
		 * The jurisdiction the rate limits' Durable Objects are kept in, such as `eu`. Outside any
		 * when unset. A value Cloudflare doesn't know is an error, logged on each count, and each
		 * isolate then counts alone.
		 */
		DURABLE_OBJECT_JURISDICTION?: string;
		/** Least time in ms to answer about a sign-up code. 1000 unless set (tests). */
		ANSWER_FLOOR_MS?: string;
		/** Seconds before a missed back-channel logout is first tried again. 60 unless set (tests). */
		LOGOUT_RETRY_SECONDS?: string;
	}
}
