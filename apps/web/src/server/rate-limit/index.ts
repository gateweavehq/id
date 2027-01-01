import { env } from "cloudflare:workers";
import type { BetterAuthRateLimitOptions } from "better-auth";
import { DEFAULT_AUTH_LIMIT } from "../auth/config";
import type { Mailer } from "../email/mailer";
import { CODE_MAIL, INVITATION_MAIL } from "../jobs";
import { configuredJurisdiction, objectsIn } from "../jurisdiction";
import { type Decision, LocalLimiter, type Rule } from "./gcra";

export { RateLimiter } from "./durable-object";

/**
 * Each auth rule also gets an hourly allowance of this many times its burst, so a client cannot
 * keep going by pacing itself to the short window: sign-in attempts are held to 60 an hour
 * instead of 3 every 10 seconds, which would be 1,080.
 */
export const HOURLY_MULTIPLE = 20;

/**
 * Emails one address can be sent, whatever they are: 5 at once, refilling over an hour, within
 * 10 that refill over a day.
 */
export const EMAILS_PER_RECIPIENT: Rule[] = [
	{ window: 60 * 60, max: 5 },
	{ window: 24 * 60 * 60, max: 10 },
];

/**
 * Reset links and sign-up codes one address can be sent, counted apart from `EMAILS_PER_RECIPIENT`.
 * Anyone can have another email sent to an address (an attempt to sign up with it brings a notice
 * that it has an account), and none of those can use up what is left here.
 */
export const WAYS_IN_PER_RECIPIENT: Rule[] = [
	{ window: 60 * 60, max: 5 },
	{ window: 24 * 60 * 60, max: 10 },
];

/**
 * Notices about a change to their own account one address can be sent, counted apart too: the
 * notice that an address has an account, an invitation and the like never use up what is left here.
 */
export const NOTICES_PER_RECIPIENT: Rule[] = [
	{ window: 60 * 60, max: 5 },
	{ window: 24 * 60 * 60, max: 10 },
];

/**
 * Sign-up codes one address can be sent. With three attempts at each 6-digit code, that holds the
 * guesses against an address to about one chance in 33,000 a day.
 */
export const SIGN_UP_CODES_PER_ADDRESS: Rule[] = [
	{ window: 60 * 60, max: 5 },
	{ window: 24 * 60 * 60, max: 10 },
];

/** Invitations one person can send, so a workspace cannot be a way to mail strangers. */
export const INVITATIONS_PER_PERSON: Rule[] = [
	{ window: 60 * 60, max: 30 },
	{ window: 24 * 60 * 60, max: 100 },
];

/**
 * Invitations one address can be sent, from anyone. Well under `EMAILS_PER_RECIPIENT`, so that nobody
 * can use up what that address has left for a sign-up code or a password reset by inviting it.
 */
export const INVITATIONS_PER_ADDRESS: Rule[] = [{ window: 24 * 60 * 60, max: 3 }];

/**
 * Passwords one person's sessions can offer, from however many addresses: 10 at once, refilling over an
 * hour, within 30 that refill over a day. Someone who has forgotten theirs will have gone for a reset
 * long before this.
 */
export const PASSWORD_TRIES_PER_PERSON: Rule[] = [
	{ window: 60 * 60, max: 10 },
	{ window: 24 * 60 * 60, max: 30 },
];

/** Longer than an authenticator's code stays good: its own 30 seconds and one step either side. */
export const CODE_CLAIM: Rule[] = [{ window: 120, max: 1 }];

/**
 * Confirmation tries one person's sessions can offer, from however many addresses, shared by
 * passkey and authenticator alike: a guess at either is a guess at the account. Held to what
 * passwords are, since either is a way in front of the account's factors.
 */
export const CONFIRMATION_TRIES_PER_PERSON: Rule[] = [
	{ window: 60 * 60, max: 10 },
	{ window: 24 * 60 * 60, max: 30 },
];

/**
 * Changes of address one person can ask for. Each sends a code, at three tries, and a notice to the
 * address the account has.
 */
export const EMAIL_CHANGES_PER_PERSON: Rule[] = [
	{ window: 60 * 60, max: 3 },
	{ window: 24 * 60 * 60, max: 6 },
];

const local = new LocalLimiter();

/**
 * Better Auth's rate limit storage. Better Auth counts per client address and path. Paths with
 * a rule of their own (sign-in, sign-up, password reset) are counted in a
 * Durable Object, so their limits hold across every isolate and location; in memory, each
 * isolate would give an attacker a fresh allowance. Everything else, mostly session checks,
 * keeps the default limit in this isolate, which costs nothing per request.
 */
export const authRateLimits: NonNullable<BetterAuthRateLimitOptions["customStorage"]> = {
	async consume(key, rule) {
		if (rule.window === DEFAULT_AUTH_LIMIT.window && rule.max === DEFAULT_AUTH_LIMIT.max) {
			return local.consume(key, [rule], Date.now());
		}
		return consumeDurably(`auth:${key}`, [
			rule,
			{ window: 60 * 60, max: rule.max * HOURLY_MULTIPLE },
		]);
	},
};

/** Reports of a failed page that one network may have counted. */
export const PAGE_REPORTS_PER_NETWORK: Rule[] = [{ window: 60 * 60, max: 1 }];

/** Whether a report from this address is to be counted: one a network and hour. */
export async function allowPageReport(address: string): Promise<boolean> {
	const { allowed } = await consumeDurably(
		`page-report:${networkOf(address)}`,
		PAGE_REPORTS_PER_NETWORK,
	);
	return allowed;
}

/** An IPv4 address itself, and the /64 an IPv6 address is in, which one household holds. */
export function networkOf(address: string): string {
	if (!address.includes(":") || address.includes(".")) return address;
	const [head = "", tail] = address.toLowerCase().split("::");
	const left = head ? head.split(":") : [];
	const right = tail ? tail.split(":") : [];
	const zeros =
		tail === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill("0");
	return [...left, ...zeros, ...right]
		.slice(0, 4)
		.map((group) => group.replace(/^0+(?=.)/, ""))
		.join(":");
}

/** Email Service will not mail this one address, such as one that bounced: says nothing about the rest. */
function refusesThisAddress(error: unknown): boolean {
	return (
		error instanceof Error &&
		"code" in error &&
		typeof error.code === "string" &&
		error.code.startsWith("E_RECIPIENT_")
	);
}

/**
 * Caps how many emails any one address gets, however many clients ask for them. Over the cap,
 * an email is dropped without telling the requester, as a reset for an unknown address is. Reset
 * links and sign-up codes have a cap of their own, and so do notices about the person's own
 * account; other emails count against neither.
 * `sent` hears whether each email was accepted. An address that Email Service refuses by itself is
 * left out. Every failure is logged with its code, and for an invitation the row it is about.
 */
export function limitRecipients(
	mailer: Mailer | undefined,
	sent?: (job: typeof CODE_MAIL | typeof INVITATION_MAIL, accepted: boolean) => Promise<void>,
): Mailer | undefined {
	if (!mailer) return undefined;
	return {
		async send(email) {
			const address = email.to.trim().toLowerCase();
			const [bucket, rules] = email.wayIn
				? (["email-way-in", WAYS_IN_PER_RECIPIENT] as const)
				: email.notice
					? (["email-notice", NOTICES_PER_RECIPIENT] as const)
					: (["email", EMAILS_PER_RECIPIENT] as const);
			const { allowed } = await consumeDurably(`${bucket}:${address}`, rules);
			if (!allowed) {
				console.warn("email: not sent, this address got too many emails recently");
				return;
			}
			const { wayIn: _wayIn, code: _code, invitation, notice: _notice, ref, ...message } = email;
			const job = invitation ? INVITATION_MAIL : CODE_MAIL;
			try {
				await mailer.send(message);
			} catch (error) {
				console.warn(
					`email: ${job} not sent: ${failureCode(error)}${ref ? `, invitation ${ref}` : ""}`,
				);
				if (!refusesThisAddress(error)) await sent?.(job, false);
				throw error;
			}
			await sent?.(job, true);
		},
	};
}

/** Email Service's own code, or the error's name: never its message, which may hold the address. */
function failureCode(error: unknown): string {
	if (!(error instanceof Error)) return "unknown";
	const code = "code" in error && typeof error.code === "string" ? error.code : "";
	return /^E_[A-Z0-9_]+$/.test(code) ? code : error.name;
}

/** Whether an address may be sent another sign-up code, however many clients ask for one. */
export async function allowSignUpCode(email: string): Promise<boolean> {
	const { allowed } = await consumeDurably(`sign-up-code:${email}`, SIGN_UP_CODES_PER_ADDRESS);
	return allowed;
}

/** Whether this person may invite this address, whichever workspace it is for. */
export async function allowInvitation(inviterId: string, email: string): Promise<boolean> {
	const person = await consumeDurably(`invited-by:${inviterId}`, INVITATIONS_PER_PERSON);
	if (!person.allowed) return false;
	const address = await consumeDurably(`invited:${email}`, INVITATIONS_PER_ADDRESS);
	return address.allowed;
}

/** Whether someone signed in as this person may offer another password, wherever from. */
export async function allowPasswordTry(userId: string): Promise<boolean> {
	const { allowed } = await consumeDurably(`password-try:${userId}`, PASSWORD_TRIES_PER_PERSON);
	return allowed;
}

/** Emails one person gets about those tries running out: one a day, since each says the same. */
export const SPENT_TRIES_EMAILS_PER_PERSON: Rule[] = [{ window: 24 * 60 * 60, max: 1 }];

/** Whether this person may be emailed about those tries running out. Counts this one if so. */
export async function allowSpentTriesEmail(userId: string): Promise<boolean> {
	const { allowed } = await consumeDurably(
		`password-tries-told:${userId}`,
		SPENT_TRIES_EMAILS_PER_PERSON,
	);
	return allowed;
}

/** Whether someone signed in as this person may try to confirm a factor again, wherever from. */
export async function allowConfirmationTry(userId: string): Promise<boolean> {
	const { allowed } = await consumeDurably(`confirm-try:${userId}`, CONFIRMATION_TRIES_PER_PERSON);
	return allowed;
}

/** Whether this person may ask to change their address again, wherever from. */
export async function allowEmailChange(userId: string): Promise<boolean> {
	const { allowed } = await consumeDurably(`email-change:${userId}`, EMAIL_CHANGES_PER_PERSON);
	return allowed;
}

/** Whether this code has not been offered for this person since it became good. */
export async function firstUseOfCode(key: string): Promise<boolean> {
	const { allowed } = await consumeDurably(`totp-code:${key}`, CODE_CLAIM);
	return allowed;
}

async function consumeDurably(key: string, rules: Rule[]): Promise<Decision> {
	try {
		// Keys hold addresses, so they are hashed before they become Durable Object names, which
		// the dashboard can show. In the deployment's jurisdiction: counts in objects from before it
		// start again there.
		const limiters = objectsIn(env.RATE_LIMITER, configuredJurisdiction());
		return await limiters.getByName(await sha256(key)).consume(rules);
	} catch (error) {
		// Counting in this isolate alone is weaker, but better than refusing everyone or no one.
		console.error("rate limit: Durable Object unavailable, counting in this isolate", error);
		return local.consume(key, rules, Date.now());
	}
}

async function sha256(text: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
