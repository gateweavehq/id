/**
 * Settings ID runs without (see src/server/env.d.ts). `secrets.required` in wrangler.jsonc
 * stops a deploy that lacks BETTER_AUTH_SECRET, but in local dev it also drops every other key
 * from .dev.vars. So in dev, these are added to the list when .dev.vars sets them.
 */
export const OPTIONAL_SECRETS = [
	"ANSWER_FLOOR_MS",
	"BETTER_AUTH_URL",
	"GITHUB_CLIENT_ID",
	"GITHUB_CLIENT_SECRET",
	"GATEWEAVE_ENVIRONMENT",
	"EMAIL_FROM",
	"TURNSTILE_SITE_KEY",
	"TURNSTILE_SECRET_KEY",
	"TURNSTILE_TEST_MODE",
	"CHECK_BREACHED_PASSWORDS",
	"DURABLE_OBJECT_JURISDICTION",
	"OIDC_MACHINE_CLIENTS",
	"OIDC_PAIRWISE_SECRET",
	"PASSKEY_HANDLE_SECRET",
	"LEGAL_NOTICE_URL",
	"LOGOUT_RETRY_SECONDS",
	"PRIVACY_POLICY_URL",
	"SIGN_UP_REQUEST_URL",
	"TERMS_URL",
] as const;

/** What local dev loads from .dev.vars: the required secrets, and the optional ones it sets. */
export function devSecrets(required: readonly string[], set: ReadonlySet<string>): string[] {
	return [...required, ...OPTIONAL_SECRETS.filter((key) => set.has(key))];
}
