import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { passkeyUserHandle } from "../src/server/auth/user-handle";
import { FakeAuthenticator } from "./fake-authenticator";
import { PASSKEY_HANDLE_SECRET, startId } from "./id-worker";
import { totp } from "./totp";

// "Changing the email address" in docs/architecture.md, through the public routes of the built Worker.

const origin = "https://id.test";
const PASSWORD = "a-long-password-for-tests";

let id: Awaited<ReturnType<typeof startId>>;

beforeAll(async () => {
	id = await startId(origin);
});

afterAll(async () => {
	await id?.dispose();
});

let clients = 0;
const newClient = () => `198.51.100.${++clients}`;

function api(path: string, init: { cookie?: string; body?: object } = {}) {
	return id.fetchIn(0, `${origin}/api/auth${path}`, {
		method: init.body ? "POST" : "GET",
		headers: {
			origin,
			"cf-connecting-ip": newClient(),
			...(init.body && { "content-type": "application/json" }),
			...(init.cookie && { cookie: init.cookie }),
		},
		body: init.body && JSON.stringify(init.body),
	});
}

const cookieOf = (response: Response) =>
	response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0] ?? "")
		.filter((cookie) => !cookie.endsWith("="))
		.join("; ");

async function mailTo(email: string, subject: RegExp) {
	for (let attempt = 0; attempt < 100; attempt++) {
		const sent = (await id.emails()).find(
			(message) => message.to === email && subject.test(message.subject),
		);
		if (sent) return sent;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`No mail like ${subject} reached ${email}`);
}
const codeIn = (text: string) => /\b\d{6}\b/.exec(text)?.[0] ?? "";
const changeCode = async (email: string) =>
	codeIn((await mailTo(email, /to confirm your new/)).text);

let people = 0;

/** An account made with a sign-up code, with a password unless asked otherwise. */
async function newPerson({ password = true } = {}) {
	const email = `change-${++people}@example.com`;
	await api("/email-otp/send-verification-otp", { body: { email, type: "sign-in" } });
	const otp = codeIn((await mailTo(email, /is your .* code/)).text);
	const entered = await api("/sign-in/email-otp", { body: { email, otp, name: "Ada" } });
	expect(entered.status).toBe(200);
	const { user } = (await entered.clone().json()) as { user: { id: string } };
	const cookie = cookieOf(entered);
	if (password) {
		const chosen = await api("/account/first-password", {
			cookie,
			body: { newPassword: PASSWORD },
		});
		expect(chosen.status).toBe(200);
	}
	return { email, userId: user.id, cookie, fresh: `new-${people}@example.net` };
}

const signIn = (email: string) => api("/sign-in/email", { body: { email, password: PASSWORD } });

const ask = (cookie: string, email: string, password: string | undefined = PASSWORD) =>
	api("/account/email/request", { cookie, body: { email, password } });
const confirm = (cookie: string, code: string) =>
	api("/account/email/confirm", { cookie, body: { code } });

const addressOf = async (userId: string) =>
	(
		await id.db
			.prepare("SELECT email FROM user WHERE id = ?")
			.bind(userId)
			.first<{ email: string }>()
	)?.email;

describe("changing the email address", () => {
	it("the old address stays until the code sent to the new one is confirmed", async () => {
		const person = await newPerson();
		const elsewhere = cookieOf(await signIn(person.email));

		const asked = await ask(person.cookie, person.fresh.toUpperCase());
		expect(asked.status).toBe(200);
		const code = await changeCode(person.fresh);
		const notice = await mailTo(person.email, /asked to change/);
		expect(notice.text).toContain(person.fresh);
		expect(notice.text).not.toContain(code);

		expect(await addressOf(person.userId)).toBe(person.email);
		expect((await signIn(person.email)).status).toBe(200);

		const confirmed = await confirm(person.cookie, code);
		expect(confirmed.status).toBe(200);
		expect(await addressOf(person.userId)).toBe(person.fresh);
		expect((await signIn(person.fresh)).status).toBe(200);
		expect((await signIn(person.email)).status).toBe(401);
		expect((await mailTo(person.email, /was changed/)).text).toContain(person.fresh);
		await id.auditEventRecorded(person.userId, { type: "email_changed" });

		// Every other session ended; this one stays.
		expect(await (await api("/get-session", { cookie: elsewhere })).json()).toBeNull();
		expect(await (await api("/get-session", { cookie: person.cookie })).json()).toMatchObject({
			user: { email: person.fresh, emailVerified: true },
		});
		// The code is spent.
		expect((await confirm(person.cookie, code)).status).toBe(400);
	});

	it("asks an account with a second factor to confirm it first, at both steps", async () => {
		const person = await newPerson();
		const enabled = await api("/two-factor/enable", {
			cookie: person.cookie,
			body: { password: PASSWORD },
		});
		const { totpURI } = (await enabled.json()) as { totpURI: string };
		const key = new URL(totpURI).searchParams.get("secret") ?? "";
		const verified = await api("/two-factor/verify-totp", {
			cookie: person.cookie,
			body: { code: totp(key) },
		});
		const cookie = cookieOf(verified);

		const refused = await ask(cookie, person.fresh);
		expect(refused.status).toBe(403);
		expect(await refused.json()).toMatchObject({ code: "CONFIRM_FIRST" });

		const confirmedFactor = await api("/account/confirm-factor/totp", {
			cookie,
			body: { code: totp(key, { steps: 1 }) },
		});
		expect(confirmedFactor.status).toBe(200);
		expect((await ask(cookie, person.fresh)).status).toBe(200);
		const code = await changeCode(person.fresh);

		// The ten minutes end before the code is entered.
		await id.db
			.prepare("UPDATE session SET factor_confirmed_at = ? WHERE user_id = ?")
			.bind(Date.now() - 11 * 60 * 1000, person.userId)
			.run();
		expect((await confirm(cookie, code)).status).toBe(403);
		expect(await addressOf(person.userId)).toBe(person.email);
	});

	it("works for an account with a passkey and no password", async () => {
		const person = await newPerson({ password: false });
		const authenticator = new FakeAuthenticator(origin);
		const options = await api("/passkey/generate-register-options", { cookie: person.cookie });
		const registered = await api("/passkey/verify-registration", {
			cookie: `${person.cookie}; ${cookieOf(options)}`,
			body: { response: authenticator.register((await options.json()) as { challenge: string }) },
		});
		expect(registered.status).toBe(200);
		expect((await ask(person.cookie, person.fresh, undefined)).status).toBe(403);

		const challenge = await api("/account/confirm-factor/passkey-options", {
			cookie: person.cookie,
			body: {},
		});
		const confirmedFactor = await api("/account/confirm-factor/passkey", {
			cookie: person.cookie,
			body: {
				response: authenticator.signIn((await challenge.json()) as { challenge: string }, {
					userHandle: passkeyUserHandle(person.userId, PASSKEY_HANDLE_SECRET),
				}),
			},
		});
		expect(confirmedFactor.status).toBe(200);
		expect((await ask(person.cookie, person.fresh, undefined)).status).toBe(200);
		expect((await confirm(person.cookie, await changeCode(person.fresh))).status).toBe(200);
		expect(await addressOf(person.userId)).toBe(person.fresh);
	});

	it("answers for another account's address as for a free one, and never moves to it", async () => {
		const owner = await newPerson();
		const person = await newPerson();
		const free = await ask(person.cookie, person.fresh);
		const taken = await ask(person.cookie, owner.email);
		expect(taken.status).toBe(free.status);
		expect(await taken.json()).toEqual(await free.json());

		const told = await mailTo(owner.email, /tried to move/);
		expect(codeIn(told.text)).toBe("");
		const guess = await confirm(person.cookie, "000000");
		expect(guess.status).toBe(400);
		expect(await guess.json()).toMatchObject({ code: "INVALID_OTP" });
		expect(await addressOf(person.userId)).toBe(person.email);
	});

	it("does not move to an address that got an account while the code was on its way", async () => {
		const person = await newPerson();
		await ask(person.cookie, person.fresh);
		const code = await changeCode(person.fresh);
		const other = await newPerson();
		await id.db
			.prepare("UPDATE user SET email = ? WHERE id = ?")
			.bind(person.fresh, other.userId)
			.run();
		expect((await confirm(person.cookie, code)).status).toBe(400);
		expect(await addressOf(person.userId)).toBe(person.email);
	});

	it("gives a code three tries and ten minutes, and only the newest code counts", async () => {
		const person = await newPerson();
		await ask(person.cookie, person.fresh);
		const code = await changeCode(person.fresh);
		for (let i = 0; i < 3; i++) {
			expect((await confirm(person.cookie, notTheCode(code))).status).toBe(400);
		}
		expect((await confirm(person.cookie, code)).status).toBe(400);

		const second = `second-${person.fresh}`;
		await ask(person.cookie, second);
		const stale = await changeCode(second);
		const third = `third-${person.fresh}`;
		await ask(person.cookie, third);
		const latest = await changeCode(third);
		if (stale !== latest) expect((await confirm(person.cookie, stale)).status).toBe(400);
		await id.db
			.prepare("UPDATE verification SET expires_at = ? WHERE identifier = ?")
			.bind(Date.now() - 1000, `email-change:${person.userId}`)
			.run();
		expect((await confirm(person.cookie, latest)).status).toBe(400);
		expect(await addressOf(person.userId)).toBe(person.email);
	});

	it("takes the code only in the session that asked for it", async () => {
		const person = await newPerson();
		const elsewhere = cookieOf(await signIn(person.email));
		await ask(person.cookie, person.fresh);
		const code = await changeCode(person.fresh);
		expect((await confirm(elsewhere, code)).status).toBe(400);
		expect((await confirm(person.cookie, code)).status).toBe(200);
	});

	it("refuses a wrong password, an old session and too many requests", async () => {
		const person = await newPerson();
		expect((await ask(person.cookie, person.fresh, "not-the-password")).status).toBe(400);
		expect((await ask(person.cookie, person.email)).status).toBe(400);
		for (let i = 0; i < 3; i++) {
			expect((await ask(person.cookie, `${i}-${person.fresh}`)).status).toBe(200);
		}
		expect((await ask(person.cookie, person.fresh)).status).toBe(429);

		const old = await newPerson();
		await id.db
			.prepare("UPDATE session SET created_at = ? WHERE user_id = ?")
			.bind(Date.now() - 2 * 24 * 60 * 60 * 1000, old.userId)
			.run();
		expect((await ask(old.cookie, old.fresh)).status).toBe(403);
		expect(await addressOf(old.userId)).toBe(old.email);
	});

	it("ends the reset links sent to the old address and the apps' tokens from other sessions", async () => {
		const person = await newPerson();
		await api("/request-password-reset", { body: { email: person.email } });
		const link = /reset-password[^\s]*/.exec((await mailTo(person.email, /password/i)).text)?.[0];
		expect(link).toBeTruthy();
		const resets = () =>
			id.db
				.prepare(
					"SELECT COUNT(*) AS n FROM verification WHERE identifier LIKE 'reset-password-sha256:%' AND value = ?",
				)
				.bind(person.userId)
				.first<{ n: number }>();
		expect((await resets())?.n).toBe(1);

		const now = Date.now();
		await id.db
			.prepare(
				"INSERT INTO oauth_client (id, client_id, redirect_uris) VALUES ('c-change', 'c-change', '[]')",
			)
			.run();
		await id.db
			.prepare(
				"INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes, expires_at, created_at) VALUES ('r-change', 'r-change', 'c-change', ?, '[]', ?, ?)",
			)
			.bind(person.userId, now + 60_000, now)
			.run();

		await ask(person.cookie, person.fresh);
		// Signed in somewhere else too. One refresh token for each session, to tell the kept one apart.
		expect((await signIn(person.email)).status).toBe(200);
		const sessionIds = async () =>
			(
				await id.db
					.prepare("SELECT id FROM session WHERE user_id = ? ORDER BY id")
					.bind(person.userId)
					.all<{ id: string }>()
			).results.map((row) => row.id);
		const before = await sessionIds();
		expect(before).toHaveLength(2);
		for (const sessionId of before) {
			await id.db
				.prepare(
					"INSERT INTO oauth_refresh_token (id, token, client_id, user_id, session_id, scopes, expires_at, created_at) VALUES (?, ?, 'c-change', ?, ?, '[]', ?, ?)",
				)
				.bind(`r-${sessionId}`, `r-${sessionId}`, person.userId, sessionId, now + 60_000, now)
				.run();
		}
		expect((await confirm(person.cookie, await changeCode(person.fresh))).status).toBe(200);
		expect((await resets())?.n).toBe(0);
		// Gone, not marked as revoked: a revoked one coming back would end the kept browser's too.
		const left = (
			await id.db
				.prepare("SELECT id, revoked FROM oauth_refresh_token WHERE user_id = ? ORDER BY id")
				.bind(person.userId)
				.all<{ id: string; revoked: number | null }>()
		).results;
		const kept = await sessionIds();
		expect(kept).toHaveLength(1);
		expect(left).toEqual(kept.map((sessionId) => ({ id: `r-${sessionId}`, revoked: null })));
	});
});

describe("an address change that stops halfway", () => {
	it("has ended the apps' tokens and told the old mailbox before the other sessions end", async () => {
		const person = await newPerson();
		await signIn(person.email);
		const now = Date.now();
		await id.db
			.prepare(
				"INSERT INTO oauth_client (id, client_id, redirect_uris) VALUES ('c-stop', 'c-stop', '[]')",
			)
			.run();
		for (const table of ["oauth_access_token", "oauth_refresh_token"]) {
			await id.db
				.prepare(
					`INSERT INTO ${table} (id, token, client_id, user_id, scopes, expires_at, created_at) VALUES ('t-stop', 't-stop', 'c-stop', ?, '[]', ?, ?)`,
				)
				.bind(person.userId, now + 60_000, now)
				.run();
		}
		await ask(person.cookie, person.fresh);
		const code = await changeCode(person.fresh);
		await id.db
			.prepare(
				"CREATE TRIGGER stop BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'stop'); END",
			)
			.run();
		try {
			expect((await confirm(person.cookie, code)).status).toBe(500);
		} finally {
			await id.db.prepare("DROP TRIGGER stop").run();
		}
		expect(await addressOf(person.userId)).toBe(person.fresh);
		const held = (table: string) =>
			id.db
				.prepare(`SELECT revoked, expires_at AS expiresAt FROM ${table} WHERE id = 't-stop'`)
				.first<{ revoked: number | null; expiresAt: number }>();
		expect((await held("oauth_access_token"))?.revoked).not.toBeNull();
		expect((await held("oauth_refresh_token"))?.expiresAt ?? 0).toBeLessThan(now);
		expect((await mailTo(person.email, /was changed/)).text).toContain(person.fresh);
	});
});

function notTheCode(code: string) {
	return code === "000000" ? "000001" : "000000";
}
