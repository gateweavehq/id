import { afterAll, beforeAll, expect, it, vi } from "vitest";
import tr from "../messages/tr.json";
import { type SentEmail, startId } from "./id-worker";

// A mail started from a Turkish page is Turkish, chosen as the sign-in pages choose theirs, and the
// pages its link opens are Turkish for a Turkish browser. Without a known language both are English.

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

function post(path: string, body: object, language?: string, cookie?: string) {
	return id.fetch(`${origin}/api/auth${path}`, {
		method: "POST",
		headers: {
			origin,
			"cf-connecting-ip": `203.0.113.${++clients}`,
			"content-type": "application/json",
			...(language && { "accept-language": language }),
			...(cookie && { cookie }),
		},
		body: JSON.stringify(body),
	});
}

/** The next mail to this address, after the ones already seen. It goes out after the response. */
const seen = new Set<string>();
async function mailTo(address: string): Promise<SentEmail> {
	return await vi.waitFor(async () => {
		const sent = (await id.emails()).find(
			(mail) => mail.to === address && !seen.has(`${mail.to}\n${mail.text}`),
		);
		if (!sent) throw new Error(`no new mail for ${address}`);
		seen.add(`${sent.to}\n${sent.text}`);
		return sent;
	});
}

async function signUp(email: string, language?: string) {
	const asked = await post(
		"/email-otp/send-verification-otp",
		{ email, type: "sign-in" },
		language,
	);
	expect(asked.status).toBe(200);
	const mail = await mailTo(email);
	const otp = /\b\d{6}\b/.exec(mail.subject)?.[0];
	const entered = await post("/sign-in/email-otp", { email, otp, name: "Ada" });
	expect(entered.status).toBe(200);
	const cookie = entered.headers
		.getSetCookie()
		.map((each) => each.split(";")[0])
		.join("; ");
	expect(
		(await post("/account/first-password", { newPassword: PASSWORD }, undefined, cookie)).status,
	).toBe(200);
	return { mail, cookie };
}

it("writes the code, account and reset mails in the language of the page", async () => {
	const { mail: code } = await signUp("turkce@example.com", "tr-TR,en;q=0.8");
	expect(code.subject).toContain("Gateweave ID kodunuz");
	expect(code.text).toContain("turkce@example.com için Gateweave ID hesabınızı oluşturmak");
	expect(code.html).toContain('<html lang="tr">');

	await post(
		"/email-otp/send-verification-otp",
		{ email: "turkce@example.com", type: "sign-in" },
		"tr",
	);
	const exists = await mailTo("turkce@example.com");
	expect(exists.subject).toBe("Zaten bir Gateweave ID hesabınız var");
	expect(exists.text).toContain(`${origin}/forgot-password?email=turkce%40example.com`);

	await post(
		"/request-password-reset",
		{ email: "turkce@example.com", redirectTo: "/reset-password" },
		"tr",
	);
	const reset = await mailTo("turkce@example.com");
	expect(reset.subject).toBe("Gateweave ID parolanızı sıfırlayın");
	expect(reset.text).toContain(`Yeni parola seçin: ${origin}/reset-password#`);
});

it("stays in English without a known language", async () => {
	const { mail } = await signUp("english@example.com", "fr");
	expect(mail.subject).toContain("is your Gateweave ID code");
	expect(mail.html).toContain('<html lang="en">');

	await post("/request-password-reset", {
		email: "english@example.com",
		redirectTo: "/reset-password",
	});
	expect((await mailTo("english@example.com")).subject).toBe("Reset your Gateweave ID password");
});

it("writes both invitations in the language of the inviter's page", async () => {
	const { cookie } = await signUp("inviter@example.com");
	const made = await post(
		"/organization/create",
		{ name: "Atlas", slug: "atlas" },
		undefined,
		cookie,
	);
	expect(made.status).toBe(200);
	const { id: organizationId } = (await made.json()) as { id: string };
	const invited = await post(
		"/organization/invite-member",
		{ organizationId, email: "davetli@example.com", role: "member" },
		"tr",
		cookie,
	);
	expect(invited.status).toBe(200);
	const toWorkspace = await mailTo("davetli@example.com");
	expect(toWorkspace.subject).toBe("Gateweave ID çalışma alanı daveti");
	expect(toWorkspace.text).toContain(
		'inviter@example.com sizi Gateweave ID üzerindeki "Atlas" çalışma alanına üye olarak davet etti.',
	);

	await id.db
		.prepare("UPDATE deployment SET owner_id = (SELECT id FROM user WHERE email = ?) WHERE id = 1")
		.bind("inviter@example.com")
		.run();
	const sent = await post(
		"/deployment/invitations/create",
		{ email: "yeni@example.com" },
		"tr",
		cookie,
	);
	expect(sent.status).toBe(200);
	const toServer = await mailTo("yeni@example.com");
	expect(toServer.subject).toBe("Gateweave ID daveti");
	expect(toServer.text).toContain(`Hesabınızı oluşturun: ${origin}/join#`);
});

it("writes the mails started from the account page in the language of that page", async () => {
	const address = "hesap@example.com";
	const { cookie: first } = await signUp(address);
	await signUp("dolu@example.com");
	const cookieOf = (response: Response) =>
		response.headers
			.getSetCookie()
			.map((each) => each.split(";")[0])
			.join("; ");

	const changed = await post(
		"/change-password",
		{ currentPassword: PASSWORD, newPassword: `${PASSWORD}-2` },
		"tr",
		first,
	);
	expect(changed.status).toBe(200);
	const cookie = cookieOf(changed);
	expect((await mailTo(address)).subject).toBe("Gateweave ID parolanız değiştirildi");

	const password = `${PASSWORD}-2`;
	const taken = await post(
		"/account/email/request",
		{ email: "dolu@example.com", password },
		"tr",
		cookie,
	);
	expect(taken.status).toBe(200);
	expect((await mailTo(address)).subject).toBe("Birisi Gateweave ID adresinizi değiştirmek istedi");
	expect((await mailTo("dolu@example.com")).subject).toBe(
		"Birisi bir Gateweave ID hesabını adresinize taşımak istedi",
	);

	const moved = "yeni-adres@example.com";
	expect(
		(await post("/account/email/request", { email: moved, password }, "tr", cookie)).status,
	).toBe(200);
	await mailTo(address);
	const code = await mailTo(moved);
	expect(code.subject).toContain("yeni Gateweave ID adresinizi doğrulama kodunuz");
	const otp = /\b\d{6}\b/.exec(code.subject)?.[0];
	expect((await post("/account/email/confirm", { code: otp }, "tr", cookie)).status).toBe(200);
	expect((await mailTo(address)).subject).toBe("Gateweave ID adresiniz değiştirildi");

	const wrong = () =>
		post(
			"/change-password",
			{ currentPassword: "not-the-password", newPassword: PASSWORD },
			"tr",
			cookie,
		);
	let status = 0;
	for (let tries = 0; tries < 20 && status !== 429; tries++) status = (await wrong()).status;
	expect(status).toBe(429);
	const spent = await mailTo(moved);
	expect(spent.subject).toBe("Gateweave ID parolanız için çok fazla deneme yapıldı");
	expect(spent.text).toContain(`"${tr.account_sign_out_everything}"`);
});

it("writes the mail about a deleted account in the language of the page", async () => {
	const { cookie } = await signUp("silinen@example.com");
	const gone = await post("/account/delete", { password: PASSWORD }, "tr", cookie);
	expect(gone.status).toBe(200);
	expect((await mailTo("silinen@example.com")).subject).toBe("Gateweave ID hesabınız silindi");
});

it("opens the pages those mails lead to in Turkish for a Turkish browser", async () => {
	const { cookie } = await signUp("sayfa@example.com");
	const page = async (path: string, language: string, signedIn = false) => {
		const response = await id.fetch(`${origin}${path}`, {
			headers: {
				"cf-connecting-ip": `203.0.113.${++clients}`,
				"accept-language": language,
				...(signedIn && { cookie }),
			},
		});
		expect(response.status, path).toBe(200);
		return response.text();
	};
	const heading = (html: string) => html.match(/<h1\b[^>]*>([^<]*)<\/h1>/)?.[1];

	for (const [path, signedIn, turkish, english] of [
		["/reset-password", false, tr.password_choose, "Choose a new password"],
		["/two-factor", false, tr.factor_enter_code, "Enter your code"],
		["/join", false, tr.join_heading, "Make your account"],
		["/invitations/x", true, tr.invitation_heading, "Invitation"],
	] as const) {
		const inTurkish = await page(path, "tr-TR", signedIn);
		expect(inTurkish, path).toContain('<main lang="tr"');
		expect(heading(inTurkish), path).toBe(turkish);
		const inEnglish = await page(path, "fr", signedIn);
		expect(inEnglish, path).toContain('<main lang="en"');
		expect(heading(inEnglish), path).toBe(english);
	}

	const account = await page("/account", "tr-TR", true);
	expect(account).toContain('<main lang="tr"');
	expect(heading(account)).toBe(tr.account_heading);
	expect(account).toContain(`>${tr.account_details}<`);
	// English is what the document already says it is, so the page adds nothing.
	const inEnglish = await page("/account", "fr", true);
	expect(heading(inEnglish)).toBe("Your account");
	expect(inEnglish).not.toMatch(/<main[^>]* lang=/);
});
