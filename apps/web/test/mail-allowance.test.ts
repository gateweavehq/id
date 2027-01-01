import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type SentEmail, startId } from "./id-worker";

// Notices about a change to an account are counted apart from the other emails to its address, so
// they still arrive once that other allowance is used up.

const origin = "https://id.test";
const PASSWORD = "a-long-password-for-tests";
let id: Awaited<ReturnType<typeof startId>>;
let clients = 0;

beforeAll(async () => {
	id = await startId(origin);
});

afterAll(async () => {
	await id?.dispose();
});

function post(path: string, body: object, cookie?: string) {
	return id.fetch(`${origin}/api/auth${path}`, {
		method: "POST",
		headers: {
			origin,
			"cf-connecting-ip": `203.0.113.${++clients}`,
			"content-type": "application/json",
			...(cookie && { cookie }),
		},
		body: JSON.stringify(body),
	});
}

function cookieOf(response: Response): string {
	return response.headers
		.getSetCookie()
		.map((each) => each.split(";")[0] ?? "")
		.filter((each) => !each.endsWith("="))
		.join("; ");
}

async function mails(address: string, subject: RegExp, count = 1): Promise<SentEmail[]> {
	return vi.waitFor(
		async () => {
			const found = (await id.emails()).filter(
				(mail) => mail.to === address && subject.test(mail.subject),
			);
			expect(found).toHaveLength(count);
			return found;
		},
		{ timeout: 10_000 },
	);
}

const askForCode = (email: string) =>
	post("/email-otp/send-verification-otp", { email, type: "sign-in" });

async function signUp(email: string): Promise<string> {
	expect((await askForCode(email)).status).toBe(200);
	const [mail] = await mails(email, /code/);
	const otp = /\b\d{6}\b/.exec(mail?.subject ?? "")?.[0];
	const entered = await post("/sign-in/email-otp", { email, otp, name: "Ada" });
	expect(entered.status).toBe(200);
	const cookie = cookieOf(entered);
	expect((await post("/account/first-password", { newPassword: PASSWORD }, cookie)).status).toBe(
		200,
	);
	return cookie;
}

it("still tells a person of changes to their account once other emails have run out", async () => {
	const email = "notices@example.com";
	const cookie = await signUp(email);
	const other = await signUp("other@example.com");

	// Five emails that a request from outside the account can start: the most an hour takes.
	for (let i = 0; i < 4; i++) await askForCode(email);
	await mails(email, /already have/, 4);
	const taken = await post("/account/email/request", { email, password: PASSWORD }, other);
	expect(taken.status).toBe(200);
	await mails(email, /move a/);

	const changed = await post(
		"/change-password",
		{ currentPassword: PASSWORD, newPassword: `${PASSWORD}-2`, revokeOtherSessions: true },
		cookie,
	);
	expect(changed.status).toBe(200);
	await mails(email, /password was changed/);

	const after = cookieOf(changed);
	const moved = "moved@example.com";
	const asked = await post(
		"/account/email/request",
		{ email: moved, password: `${PASSWORD}-2` },
		after,
	);
	expect(asked.status).toBe(200);
	await mails(email, /asked to change/);

	const [codeMail] = await mails(moved, /code/);
	const code = /\b\d{6}\b/.exec(codeMail?.subject ?? "")?.[0];
	expect((await post("/account/email/confirm", { code }, after)).status).toBe(200);
	await mails(email, /address was changed/);
});

it("still tells a person that their account was deleted", async () => {
	const email = "leaving@example.com";
	const cookie = await signUp(email);
	for (let i = 0; i < 4; i++) await askForCode(email);
	await mails(email, /already have/, 4);
	const other = await signUp("second@example.com");
	await post("/account/email/request", { email, password: PASSWORD }, other);
	await mails(email, /move a/);

	const deleted = await post("/account/delete", { password: PASSWORD }, cookie);
	expect(deleted.status).toBe(200);
	await mails(email, /was deleted/);
});
