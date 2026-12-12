import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { passkeyUserHandle } from "../src/server/auth/user-handle";
import { FakeAuthenticator } from "./fake-authenticator";
import { PASSKEY_HANDLE_SECRET, startId } from "./id-worker";
import { totp, wrongCode } from "./totp";

// "Confirming a second factor in place" in docs/architecture.md, through the public routes of the
// built Worker: the ceremonies, what a confirmation opens and for how long, and what it never changes.
//
// The sessions these tests need are made the same way throughout: while two-factor is off a
// password signs in alone, so a session from then is the one-factor session the feature serves.
// Enrollment happens in a second session, leaving the first as it was.

const origin = "https://id.test";
const PASSWORD = "a-long-password-for-tests";

let id: Awaited<ReturnType<typeof startId>>;

beforeAll(async () => {
	id = await startId(origin, { isolates: 2, withoutPasskeyHandleSecretIn: 1 });
});

afterAll(async () => {
	await id?.dispose();
});

let clients = 0;

function newClient() {
	return `203.0.113.${++clients}`;
}

function api(
	path: string,
	init: { client?: string; cookie?: string; body?: object } = {},
	isolate = 0,
) {
	const client = init.client ?? newClient();
	return id.fetchIn(isolate, `${origin}/api/auth${path}`, {
		method: init.body ? "POST" : "GET",
		headers: {
			origin,
			"cf-connecting-ip": client,
			...(init.body && { "content-type": "application/json" }),
			...(init.cookie && { cookie: init.cookie }),
		},
		body: init.body && JSON.stringify(init.body),
	});
}

function cookieOf(response: Response): string {
	return response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0] ?? "")
		.filter((cookie) => !cookie.endsWith("="))
		.join("; ");
}

function withCookie(cookie: string, response: Response) {
	const added = cookieOf(response);
	return added ? `${cookie}; ${added}` : cookie;
}

async function codeSentTo(email: string) {
	for (let attempt = 0; attempt < 100; attempt++) {
		const sent = (await id.emails()).find((message) => message.to === email);
		const code = /\b\d{6}\b/.exec(sent?.text ?? "")?.[0];
		if (code) return code;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`No code reached ${email}`);
}

interface Person {
	email: string;
	userId: string;
	/** The first session, made with an email code and left one-factor throughout. */
	oneFactor: string;
	/** Whatever session the test last made fresh. */
	cookie: string;
}

let people = 0;

/**
 * Someone with a password, signed in twice while they have no second factor: the first session is
 * kept one-factor for the whole test, the second is there to enroll or register from.
 */
async function newPerson(): Promise<Person> {
	const email = `confirm-${++people}@example.com`;
	await api("/email-otp/send-verification-otp", { body: { email, type: "sign-in" } });
	const otp = await codeSentTo(email);
	const entered = await api("/sign-in/email-otp", { body: { email, otp, name: "Ada" } });
	expect(entered.status).toBe(200);
	const { user } = (await entered.clone().json()) as { user: { id: string } };
	const first = cookieOf(entered);
	const chosen = await api("/account/first-password", {
		cookie: first,
		body: { newPassword: PASSWORD },
	});
	expect(chosen.status).toBe(200);
	const again = await api("/sign-in/email", { body: { email, password: PASSWORD } });
	expect(again.status).toBe(200);
	return { email, userId: user.id, oneFactor: first, cookie: cookieOf(again) };
}

/** Turns two-factor on from the person's second session, which `person.cookie` follows. */
async function enrol(person: Person): Promise<{ key: string }> {
	const asked = await api("/two-factor/enable", {
		cookie: person.cookie,
		body: { password: PASSWORD },
	});
	expect(asked.status).toBe(200);
	const { totpURI } = (await asked.json()) as { totpURI: string };
	const key = new URL(totpURI).searchParams.get("secret") ?? "";
	expect(key).not.toBe("");
	const confirmed = await api("/two-factor/verify-totp", {
		cookie: person.cookie,
		body: { code: totp(key) },
	});
	expect(confirmed.status).toBe(200);
	person.cookie = cookieOf(confirmed);
	return { key };
}

/** Adds a passkey on trust, while the person has no second factor, and returns the authenticator. */
async function addPasskeyOnTrust(person: Person): Promise<FakeAuthenticator> {
	const authenticator = new FakeAuthenticator(origin);
	const asked = await api("/passkey/generate-register-options", { cookie: person.cookie });
	expect(asked.status).toBe(200);
	const options = (await asked.clone().json()) as { challenge: string };
	const verified = await api("/passkey/verify-registration", {
		cookie: withCookie(person.cookie, asked),
		body: { response: authenticator.register(options) },
	});
	expect(verified.status).toBe(200);
	return authenticator;
}

async function confirmWithPasskey(
	cookie: string,
	authenticator: FakeAuthenticator,
	ceremony: Parameters<FakeAuthenticator["signIn"]>[1] = {},
) {
	const asked = await api("/account/confirm-factor/passkey-options", { cookie, body: {} });
	return {
		asked,
		answer: async (isolate = 0) => {
			expect(asked.status).toBe(200);
			const options = (await asked.clone().json()) as { challenge: string };
			return api(
				"/account/confirm-factor/passkey",
				{
					cookie,
					body: { response: authenticator.signIn(options, ceremony) },
				},
				isolate,
			);
		},
	};
}

function confirmWithCode(cookie: string, code: string) {
	return api("/account/confirm-factor/totp", { cookie, body: { code } });
}

async function passkeysOf(cookie: string) {
	const response = await api("/passkey/list-user-passkeys", { cookie });
	expect(response.status).toBe(200);
	return (await response.json()) as { id: string }[];
}

async function latestSession(userId: string) {
	return id.db
		.prepare(
			"SELECT id, sign_in_method, factor_confirmed_at FROM session WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
		)
		.bind(userId)
		.first<{ id: string; sign_in_method: string | null; factor_confirmed_at: number | null }>();
}

async function sessionRowByTokenCookie(userId: string, index = 0) {
	const rows = await id.db
		.prepare(
			"SELECT id, factor_confirmed_at, sign_in_method FROM session WHERE user_id = ? ORDER BY created_at",
		)
		.bind(userId)
		.all<{ id: string; factor_confirmed_at: number | null; sign_in_method: string | null }>();
	return rows.results[index];
}

async function ageSession(userId: string, ms = 2 * 24 * 60 * 60 * 1000) {
	await id.db
		.prepare("UPDATE session SET created_at = ? WHERE user_id = ?")
		.bind(Date.now() - ms, userId)
		.run();
}

async function setConfirmedAt(sessionId: string, at: number | null) {
	await id.db
		.prepare("UPDATE session SET factor_confirmed_at = ? WHERE id = ?")
		.bind(at, sessionId)
		.run();
}

describe("the confirmation ceremonies", () => {
	it("confirms with an authenticator code and opens a gated path for ten minutes", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);
		// The one-factor session asks to turn two-factor OFF: gated, because the person has a factor.
		const refused = await api("/two-factor/disable", {
			cookie: person.oneFactor,
			body: { password: PASSWORD },
		});
		expect(refused.status).toBe(403);

		const confirmed = await confirmWithCode(person.oneFactor, totp(key));
		expect(confirmed.status).toBe(200);
		// No session is made, none is rotated: nothing comes back but the answer itself.
		expect(confirmed.headers.getSetCookie()).toEqual([]);

		const allowed = await api("/two-factor/disable", {
			cookie: person.oneFactor,
			body: { password: PASSWORD },
		});
		expect(allowed.status).toBe(200);
		await id.auditEventRecorded(person.userId, { type: "factor_confirmed", detail: "totp" });
	});

	it("confirms with a passkey, writes no cookie and leaves the sign-in method as it was", async () => {
		const person = await newPerson();
		const authenticator = await addPasskeyOnTrust(person);
		const before = await latestSession(person.userId);

		const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, {
			userHandle: passkeyUserHandle(person.userId, PASSKEY_HANDLE_SECRET),
		});
		const confirmed = await answer();
		expect(confirmed.status).toBe(200);
		expect(confirmed.headers.getSetCookie()).toEqual([]);

		const row = await sessionRowByTokenCookie(person.userId, 0);
		expect(row?.factor_confirmed_at).not.toBeNull();
		expect(row?.sign_in_method).toBe("code");
		await id.auditEventRecorded(person.userId, { type: "factor_confirmed", detail: "passkey" });
		void before;
	});

	it.each(["missing", "unkeyed v1", "raw account id", "encoded account id"] as const)(
		"refuses a passkey assertion with a %s handle",
		async (kind) => {
			const person = await newPerson();
			const authenticator = await addPasskeyOnTrust(person);
			const handles = {
				missing: {},
				"unkeyed v1": {
					userHandle: createHash("sha256")
						.update(`gateweave-id:passkey-user-handle:v1:${person.userId}`)
						.digest("base64url"),
				},
				"raw account id": { userHandle: person.userId },
				"encoded account id": { userHandle: Buffer.from(person.userId).toString("base64url") },
			};
			const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, handles[kind]);
			const refused = await answer();
			expect(refused.status).toBe(401);
			expect(await refused.json()).toMatchObject({ code: "CONFIRMATION_FAILED" });
		},
	);

	it("refuses a valid assertion when the handle secret is unbound", async () => {
		const person = await newPerson();
		const authenticator = await addPasskeyOnTrust(person);
		const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, {
			userHandle: passkeyUserHandle(person.userId, PASSKEY_HANDLE_SECRET),
		});
		const refused = await answer(1);
		expect(refused.status).toBe(401);
		expect(await refused.json()).toMatchObject({ code: "CONFIRMATION_FAILED" });
		expect((await sessionRowByTokenCookie(person.userId))?.factor_confirmed_at).toBeNull();
	});

	it("refuses another account's passkey assertion", async () => {
		const owner = await newPerson();
		const theirs = await addPasskeyOnTrust(owner);
		const stranger = await newPerson();
		await addPasskeyOnTrust(stranger);

		const { answer } = await confirmWithPasskey(stranger.oneFactor, theirs, {
			userHandle: passkeyUserHandle(owner.userId, PASSKEY_HANDLE_SECRET),
		});
		const refused = await answer();
		expect(refused.status).toBe(401);
		expect(((await refused.clone().json()) as { code: string }).code).toBe("CONFIRMATION_FAILED");
	});

	it("refuses a passkey assertion whose user handle is another person's", async () => {
		const person = await newPerson();
		const authenticator = await addPasskeyOnTrust(person);
		const other = await newPerson();

		const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, {
			userHandle: passkeyUserHandle(other.userId, PASSKEY_HANDLE_SECRET),
		});
		const refused = await answer();
		expect(refused.status).toBe(401);
	});

	it("refuses the attacker's own passkey even with the victim's user handle forged", async () => {
		const victim = await newPerson();
		await addPasskeyOnTrust(victim);
		const attacker = await newPerson();
		const attackersOwn = await addPasskeyOnTrust(attacker);

		// The forged handle is the victim's exact keyed handle — the best a forger could offer, and
		// it verifies. What refuses this is ownership alone: the credential that signed is the
		// attacker's, and its row in the passkey table is not the victim's.
		const { answer } = await confirmWithPasskey(victim.oneFactor, attackersOwn, {
			userHandle: passkeyUserHandle(victim.userId, PASSKEY_HANDLE_SECRET),
		});
		const refused = await answer();
		expect(refused.status).toBe(401);
		const row = await sessionRowByTokenCookie(victim.userId, 0);
		expect(row?.factor_confirmed_at ?? null).toBeNull();
	});

	it("claims a code once: the same code does not confirm twice", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);
		const code = totp(key);

		const first = await confirmWithCode(person.oneFactor, code);
		expect(first.status).toBe(200);
		const second = await confirmWithCode(person.oneFactor, code);
		expect(second.status).toBe(401);
	});

	it("refuses another account's code", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);
		const other = await newPerson();

		const refused = await confirmWithCode(other.oneFactor, totp(key));
		expect(refused.status).toBe(401);
		// And nothing was claimed against the owner: their own confirmation still works.
		const fine = await confirmWithCode(person.oneFactor, totp(key));
		expect(fine.status).toBe(200);
	});

	it("refuses a wrong code and writes the failure with its factor class", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);

		const refused = await confirmWithCode(person.oneFactor, wrongCode(key));
		expect(refused.status).toBe(401);
		await id.auditEventRecorded(person.userId, { type: "factor_confirm_failed", detail: "totp" });
	});

	it("asks for no factor that is not there: no passkey, and two-factor off", async () => {
		const person = await newPerson();
		// Neither passkey nor authenticator: both ceremonies refuse uniformly.
		const options = await api("/account/confirm-factor/passkey-options", {
			cookie: person.oneFactor,
			body: {},
		});
		expect(options.status).toBe(401);
		const totpAnswer = await confirmWithCode(person.oneFactor, "123456");
		expect(totpAnswer.status).toBe(401);
	});

	it("does not confirm for a session that is not signed in at all", async () => {
		const options = await api("/account/confirm-factor/passkey-options", { body: {} });
		expect(options.status).toBe(401);
		const code = await confirmWithCode("", "123456");
		expect(code.status).toBe(401);
	});
});

describe("what a confirmation opens, and for how long", () => {
	it("is scoped to its own session: a sibling one-factor session stays gated", async () => {
		const person = await newPerson();
		// A second password-only session, while two-factor is still off.
		const second = await api("/sign-in/email", {
			body: { email: person.email, password: PASSWORD },
		});
		expect(second.status).toBe(200);
		const sibling = cookieOf(second);
		const { key } = await enrol(person);

		const confirmed = await confirmWithCode(person.oneFactor, totp(key));
		expect(confirmed.status).toBe(200);

		// The confirmed session passes the gate; the sibling does not. New recovery codes, rather
		// than turning it off, so the account keeps its authenticator for the second half.
		const fine = await api("/two-factor/generate-backup-codes", {
			cookie: person.oneFactor,
			body: { password: PASSWORD },
		});
		expect(fine.status).toBe(200);

		const stillGated = await api("/two-factor/generate-backup-codes", {
			cookie: sibling,
			body: { password: PASSWORD },
		});
		expect(stillGated.status).toBe(403);
	});

	it("opens enabling an authenticator for a passkey owner, which one factor alone cannot do", async () => {
		const person = await newPerson();
		const authenticator = await addPasskeyOnTrust(person);
		// They have a second factor — the passkey — so turning two-factor on is not a first
		// enrollment: a session with one factor is refused, confirmed or not.
		const refused = await api("/two-factor/enable", {
			cookie: person.oneFactor,
			body: { password: PASSWORD },
		});
		expect(refused.status).toBe(403);

		const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, {
			userHandle: passkeyUserHandle(person.userId, PASSKEY_HANDLE_SECRET),
		});
		expect((await answer()).status).toBe(200);
		const allowed = await api("/two-factor/enable", {
			cookie: person.oneFactor,
			body: { password: PASSWORD },
		});
		expect(allowed.status).toBe(200);
	});

	it("ends after ten minutes, checked on every request", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);

		const confirmed = await confirmWithCode(person.oneFactor, totp(key));
		expect(confirmed.status).toBe(200);
		const row = await sessionRowByTokenCookie(person.userId, 0);
		expect(row).toBeDefined();

		// Eleven minutes ago: the window has ended, and using it does not extend it.
		await setConfirmedAt(row?.id ?? "", Date.now() - 11 * 60 * 1000);
		const refused = await api("/two-factor/disable", {
			cookie: person.oneFactor,
			body: { password: PASSWORD },
		});
		expect(refused.status).toBe(403);
	});

	it("opens the passkey gates: remove and register from an old one-factor session", async () => {
		const person = await newPerson();
		const authenticator = await addPasskeyOnTrust(person);
		const passkey = (await passkeysOf(person.cookie))[0];
		expect(passkey).toBeDefined();
		// Old enough that even freshness fails, so only a confirmation can open either path.
		await ageSession(person.userId);

		const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, {
			userHandle: passkeyUserHandle(person.userId, PASSKEY_HANDLE_SECRET),
		});
		const confirmed = await answer();
		expect(confirmed.status).toBe(200);

		// Adding one: the whole ceremony fits in the window.
		const second = new FakeAuthenticator(origin);
		const asked = await api("/passkey/generate-register-options", { cookie: person.oneFactor });
		expect(asked.status).toBe(200);
		const options = (await asked.clone().json()) as { challenge: string };
		const registered = await api("/passkey/verify-registration", {
			cookie: withCookie(person.oneFactor, asked),
			body: { response: second.register(options) },
		});
		expect(registered.status).toBe(200);

		// Removing the first is open too.
		const removed = await api("/account/remove-passkey", {
			cookie: person.oneFactor,
			body: { id: passkey?.id ?? "" },
		});
		expect(removed.status).toBe(200);
	});

	it("without a confirmation, the same old session is refused for freshness", async () => {
		const person = await newPerson();
		await addPasskeyOnTrust(person);
		await ageSession(person.userId);

		const asked = await api("/passkey/generate-register-options", { cookie: person.oneFactor });
		expect(asked.status).toBe(403);
		expect(((await asked.clone().json()) as { code: string }).code).toBe("SESSION_NOT_FRESH");
	});

	it("fails the second registration step when the window ends between the two", async () => {
		const person = await newPerson();
		const authenticator = await addPasskeyOnTrust(person);
		await ageSession(person.userId);

		const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, {
			userHandle: passkeyUserHandle(person.userId, PASSKEY_HANDLE_SECRET),
		});
		const confirmed = await answer();
		expect(confirmed.status).toBe(200);

		// The first step fits in the window. Then it ends, as if the ceremony took eleven minutes.
		const second = new FakeAuthenticator(origin);
		const asked = await api("/passkey/generate-register-options", { cookie: person.oneFactor });
		expect(asked.status).toBe(200);
		const options = (await asked.clone().json()) as { challenge: string };
		const row = await sessionRowByTokenCookie(person.userId, 0);
		await setConfirmedAt(row?.id ?? "", Date.now() - 11 * 60 * 1000);

		const refused = await api("/passkey/verify-registration", {
			cookie: withCookie(person.oneFactor, asked),
			body: { response: second.register(options) },
		});
		expect(refused.status).toBe(403);
	});
});

describe("what a confirmation never changes", () => {
	it("cannot be written through /update-session, and a replacement session starts without one", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);

		const written = await api("/update-session", {
			cookie: person.oneFactor,
			body: { factorConfirmedAt: new Date().toISOString() },
		});
		// However the request answers, the column is not its input: read the row.
		void written;
		const rowBefore = await sessionRowByTokenCookie(person.userId, 0);
		expect(rowBefore?.factor_confirmed_at).toBeNull();

		const confirmed = await confirmWithCode(person.oneFactor, totp(key));
		expect(confirmed.status).toBe(200);
		const rowAfter = await sessionRowByTokenCookie(person.userId, 0);
		expect(rowAfter?.factor_confirmed_at).not.toBeNull();

		// Changing the password replaces the session, and the replacement has confirmed nothing.
		const changed = await api("/change-password", {
			cookie: person.oneFactor,
			body: {
				currentPassword: PASSWORD,
				newPassword: `${PASSWORD}-two`,
				revokeOtherSessions: false,
			},
		});
		expect(changed.status).toBe(200);
		const replacement = await latestSession(person.userId);
		expect(replacement?.factor_confirmed_at).toBeNull();
	});

	it("does not pass a workspace's two-factor rule, nor count as a two-factor sign-in", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);

		const confirmed = await confirmWithCode(person.oneFactor, totp(key));
		expect(confirmed.status).toBe(200);
		// signInMethod is read straight from the row: still the one-factor sign-in it was.
		const row = await sessionRowByTokenCookie(person.userId, 0);
		expect(row?.sign_in_method).toBe("code");
	});

	it("leaves first enrollment alone: a person with no second factor still enrolls on trust", async () => {
		const person = await newPerson();
		// No confirmation anywhere, and nothing to confirm with: enrollment asks for none.
		const asked = await api("/two-factor/enable", {
			cookie: person.cookie,
			body: { password: PASSWORD },
		});
		expect(asked.status).toBe(200);
		const passkeyAsked = await api("/passkey/generate-register-options", { cookie: person.cookie });
		expect(passkeyAsked.status).toBe(200);
	});

	it("limits tries per person across client addresses", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);
		// Ten wrong tries from ten different addresses: the per-person allowance, not the per-IP one.
		for (let attempt = 0; attempt < 10; attempt++) {
			const refused = await api("/account/confirm-factor/totp", {
				client: newClient(),
				cookie: person.oneFactor,
				body: { code: wrongCode(key, attempt + 1) },
			});
			expect(refused.status).toBe(401);
		}
		const spent = await api("/account/confirm-factor/totp", {
			client: newClient(),
			cookie: person.oneFactor,
			body: { code: totp(key) },
		});
		expect(spent.status).toBe(429);
	});

	it("does not hand an authenticator enrollment's replacement session the confirmation", async () => {
		const person = await newPerson();
		const authenticator = await addPasskeyOnTrust(person);

		// Confirm in the one-factor session, then enrol an authenticator inside it.
		const { answer } = await confirmWithPasskey(person.oneFactor, authenticator, {
			userHandle: passkeyUserHandle(person.userId, PASSKEY_HANDLE_SECRET),
		});
		expect((await answer()).status).toBe(200);
		const asked = await api("/two-factor/enable", {
			cookie: person.oneFactor,
			body: { password: PASSWORD },
		});
		expect(asked.status).toBe(200);
		const { totpURI } = (await asked.json()) as { totpURI: string };
		const key = new URL(totpURI).searchParams.get("secret") ?? "";
		const verified = await api("/two-factor/verify-totp", {
			cookie: person.oneFactor,
			body: { code: totp(key) },
		});
		expect(verified.status).toBe(200);

		// Verifying replaces the session. The replacement has confirmed nothing — only a ceremony in
		// it writes that — and carries the method of what was actually shown: whoever enrolled proved
		// the passkey and the authenticator's code both, which is a two-factor sign-in's worth, so
		// `totp` is accepted and pinned, not inherited from anything. Read by the cookie it sent:
		// a replacement keeps the replaced session's created_at, so ordering by time cannot find it.
		const cookie = cookieOf(verified);
		const token = /session_token=([^.]+)/.exec(cookie)?.[1] ?? "";
		const replacement = await id.db
			.prepare("SELECT sign_in_method, factor_confirmed_at FROM session WHERE token = ?")
			.bind(token)
			.first<{ sign_in_method: string | null; factor_confirmed_at: number | null }>();
		expect(replacement?.factor_confirmed_at ?? null).toBeNull();
		expect(replacement?.sign_in_method).toBe("totp");
	});

	it("does not hand a recovery-code sign-in's session the confirmation either", async () => {
		const person = await newPerson();
		const askedEnable = await api("/two-factor/enable", {
			cookie: person.cookie,
			body: { password: PASSWORD },
		});
		expect(askedEnable.status).toBe(200);
		const { totpURI, backupCodes } = (await askedEnable.json()) as {
			totpURI: string;
			backupCodes: string[];
		};
		const key = new URL(totpURI).searchParams.get("secret") ?? "";
		const verified = await api("/two-factor/verify-totp", {
			cookie: person.cookie,
			body: { code: totp(key) },
		});
		expect(verified.status).toBe(200);

		// The first session confirms with the authenticator now on, and stands confirmed throughout.
		expect((await confirmWithCode(person.oneFactor, totp(key))).status).toBe(200);

		// A new sign-in that owes a code can instead show a recovery code. The session that makes is
		// its own: it holds no confirmation, however the first session stands.
		const challenge = await api("/sign-in/email", {
			body: { email: person.email, password: PASSWORD },
		});
		const finished = await api("/two-factor/verify-backup-code", {
			cookie: cookieOf(challenge),
			body: { code: backupCodes[0] ?? "" },
		});
		expect(finished.status).toBe(200);
		const made = await latestSession(person.userId);
		expect(made?.factor_confirmed_at ?? null).toBeNull();
		expect(made?.sign_in_method).toBe("recovery_code");
	});

	it("shows a failed confirmation on the person's activity page", async () => {
		const person = await newPerson();
		const { key } = await enrol(person);
		const refused = await confirmWithCode(person.oneFactor, wrongCode(key));
		expect(refused.status).toBe(401);
		await id.auditEventRecorded(person.userId, { type: "factor_confirm_failed", detail: "totp" });

		const activity = await api("/account/activity", { cookie: person.cookie });
		expect(activity.status).toBe(200);
		const { events } = (await activity.json()) as { events: { type: string }[] };
		expect(events.map(({ type }) => type)).toContain("factor_confirm_failed");
	});

	it("keeps session cookie caching off everywhere, which reading the row as fresh depends on", () => {
		// `confirmationOf` reads the session object as the database row itself, which holds only while
		// nothing stores sessions in cookies. Scanning the auth server's own source for the switch is
		// the pin: a `cookieCache` setting anywhere in it fails this.
		const directory = new URL("../src/server/auth/", import.meta.url);
		for (const file of readdirSync(directory)) {
			if (!file.endsWith(".ts")) continue;
			const source = readFileSync(new URL(file, directory), "utf8");
			expect(source.includes("cookieCache:"), `cookieCache set in ${file}`).toBe(false);
		}
	});
});
