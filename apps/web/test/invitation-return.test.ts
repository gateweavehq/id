import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type SentEmail, startId } from "./id-worker";

// "Create an account" from an invitation, with an address that already has one: the mail's way to
// sign in has to lead back to the invitation.

const origin = "https://id.test";
let id: Awaited<ReturnType<typeof startId>>;
let clients = 0;

beforeAll(async () => {
	id = await startId(origin);
});

afterAll(async () => {
	await id?.dispose();
});

function post(path: string, body: object, headers: Record<string, string> = {}) {
	return id.fetch(`${origin}/api/auth${path}`, {
		method: "POST",
		headers: {
			origin,
			"cf-connecting-ip": `203.0.113.${++clients}`,
			"content-type": "application/json",
			...headers,
		},
		body: JSON.stringify(body),
	});
}

const seen = new Set<string>();
async function mailTo(address: string): Promise<SentEmail> {
	return await vi.waitFor(async () => {
		const sent = (await id.emails()).find((mail) => mail.to === address && !seen.has(mail.text));
		if (!sent) throw new Error(`no new mail for ${address}`);
		seen.add(sent.text);
		return sent;
	});
}

const email = "ada@example.com";
const askForCode = (from: string) =>
	post("/email-otp/send-verification-otp", { email, type: "sign-in" }, { "x-id-return": from });

async function signInLink() {
	const mail = await mailTo(email);
	return new URL(/https:\/\/id\.test\/login\?\S+/.exec(mail.text)?.[0] ?? "");
}

it("keeps the invitation, and nothing else, in the sign-in link", async () => {
	await askForCode("/account");
	const otp = /\b\d{6}\b/.exec((await mailTo(email)).subject)?.[0];
	expect((await post("/sign-in/email-otp", { email, otp, name: "Ada" })).status).toBe(200);

	await askForCode("/invitations/abc_123");
	expect((await signInLink()).searchParams.get("redirect")).toBe("/invitations/abc_123");

	await askForCode("https://evil.example/invitations/abc");
	const other = await signInLink();
	expect(other.searchParams.get("redirect")).toBeNull();
	expect(other.searchParams.get("email")).toBe(email);
});
