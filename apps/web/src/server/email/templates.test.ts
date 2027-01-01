import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import tr from "../../../messages/tr.json";
import {
	accountDeletedEmail,
	accountExistsEmail,
	emailChangeAskedEmail,
	emailChangedEmail,
	emailChangeTakenEmail,
	passwordChangedEmail,
	passwordResetEmail,
	passwordTriesSpentEmail,
	signUpCodeEmail,
	workspaceInvitationEmail,
} from "./templates";

describe("passwordResetEmail", () => {
	it("links to the reset and says what happens", () => {
		const url = "https://id.example.com/api/auth/reset-password/token?callbackURL=%2Freset";
		const email = passwordResetEmail({ url });
		expect(email.subject).toBe("Reset your Gateweave ID password");
		expect(email.text).toContain(url);
		expect(email.text).toContain("signs you out on every device");
		expect(email.html).toContain(`href="${url}"`);
	});
});

describe("passwordTriesSpentEmail", () => {
	it("names the account, says it is refused for now and what to do, and links nowhere", () => {
		const email = passwordTriesSpentEmail({
			email: "ada@example.com",
			server: "https://id.example.com",
		});
		expect(email.subject).toBe("Too many tries at your Gateweave ID password");
		expect(email.text).toContain("ada@example.com");
		expect(email.text).toContain("even if it is the right one");
		expect(email.text).toContain("Sign out of everything");
		// Someone who reads this may be under attack, and a link would teach them to follow one.
		expect(email.text).not.toContain("http");
		expect(email.html).not.toContain("href");
	});
});

// The mail sends a worried person to one button, so it names it as the page shows it in the mail's
// own language.
describe.each(["en", "tr"] as const)("passwordTriesSpentEmail in %s", (language) => {
	it("names the account page's button by its words", () => {
		const button = readFileSync(
			new URL("../../components/account-sessions.tsx", import.meta.url),
			"utf8",
		);
		expect(button).toMatch(/>\s*\{t\("Sign out of everything"\)\}\s*<\/Button>/);
		const words = { en, tr }[language].account_sign_out_everything;
		expect(
			passwordTriesSpentEmail({
				email: "ada@example.com",
				server: "https://id.example.com",
				language,
			}).text,
		).toContain(`"${words}"`);
	});
});

describe("signUpCodeEmail", () => {
	it("shows the code in every part and says how long it works", () => {
		const email = signUpCodeEmail({ code: "123456", minutes: 10, email: "a@example.com" });
		expect(email.subject).toBe("123456 is your Gateweave ID code");
		expect(email.text).toContain("123456");
		expect(email.text).toContain("10 minutes");
		expect(email.html).toContain("123456");
	});

	it("says which address the account is for, safely", () => {
		const email = signUpCodeEmail({ code: "123456", minutes: 10, email: "a<b>@example.com" });
		expect(email.text).toContain("a<b>@example.com");
		expect(email.html).toContain("a&lt;b&gt;@example.com");
	});
});

describe("workspaceInvitationEmail", () => {
	const url = "https://id.example.com/login?redirect=%2Finvitations%2Fone";

	it("says who, what, for how long, and where to go", () => {
		const email = workspaceInvitationEmail({
			url,
			workspace: "Acme",
			inviter: "ada@example.com",
			role: "admin",
			email: "bob@example.com",
			days: 7,
		});
		expect(email.text).toContain('ada@example.com invited you to the workspace "Acme"');
		expect(email.text).toContain("as admin");
		expect(email.text).toContain("this address: bob@example.com");
		expect(email.text).toContain("7 days");
		expect(email.text).toContain(url);
		expect(email.html).toContain(`href="${url}"`);
	});

	it("keeps what someone else chose out of the subject, and out of the markup", () => {
		const email = workspaceInvitationEmail({
			url,
			workspace: "Free <b>money</b>",
			inviter: "ada@example.com",
			role: "member",
			email: "bob@example.com",
			days: 7,
		});
		expect(email.subject).toBe("An invitation to a Gateweave ID workspace");
		expect(email.html).toContain("Free &lt;b&gt;money&lt;/b&gt;");
		expect(email.html).not.toContain("<b>money");
	});

	it("explains the next step only for a workspace whose apps require two factors", () => {
		const base = {
			url,
			workspace: "Acme",
			inviter: "ada@example.com",
			role: "admin",
			email: "bob@example.com",
			days: 7,
		};
		const ordinary = workspaceInvitationEmail(base);
		expect(ordinary.text).not.toContain("two-factor sign-in");
		const required = workspaceInvitationEmail({
			...base,
			twoFactorSetupUrl: "https://id.example.com/account",
		});
		expect(required.text).toContain("your existing passkey");
		expect(required.text).toContain("password and authenticator code");
		expect(required.text).toContain("If you have neither, after joining add a passkey");
		expect(required.text).toContain("https://id.example.com/account");
		expect(required.text).toContain("Before opening this workspace's connected apps");
		expect(required.text).toContain("GitHub sign-in alone does not meet this requirement");
		expect(required.html).toContain("https://id.example.com/account");
	});
});

describe("accountExistsEmail", () => {
	it("offers signing in and a new password, and no code", () => {
		const signInUrl = "https://id.example.com/login?email=a%40b.c";
		const resetUrl = "https://id.example.com/forgot-password?email=a%40b.c";
		const email = accountExistsEmail({ signInUrl, resetUrl });
		expect(email.subject).toBe("You already have a Gateweave ID account");
		expect(email.text).toContain(signInUrl);
		expect(email.text).toContain(resetUrl);
		expect(email.html).toContain(`href="${signInUrl}"`);
		expect(email.text).not.toMatch(/\b\d{6}\b/);
	});
});

describe.each(["en", "tr"] as const)("security notices in %s", (language) => {
	const server = "https://id.example.com";
	const email = "ada@example.com";
	const to = "ada@new.example.com";

	it("name the server", () => {
		for (const notice of [
			passwordChangedEmail({ email, server, language }),
			emailChangeAskedEmail({ from: email, to, server, language }),
			emailChangedEmail({ from: email, to, server, language }),
			emailChangeTakenEmail({ server, language }),
			passwordTriesSpentEmail({ email, server, language }),
			accountDeletedEmail({ email, server, language }),
		]) {
			expect(notice.text).toContain("id.example.com");
		}
	});

	it("link the page where a password is reset when they send someone there", () => {
		for (const notice of [
			passwordChangedEmail({ email, server, language }),
			emailChangeAskedEmail({ from: email, to, server, language }),
		]) {
			expect(notice.text).toContain(`${server}/forgot-password?email=ada%40example.com`);
			expect(notice.html).toContain(`href="${server}/forgot-password?email=ada%40example.com"`);
		}
	});
});

describe("the emails that say to tell whoever runs this server", () => {
	const reach = "https://example.org/legal-notice";
	const server = "https://id.example.com";
	const email = "kim@example.com";
	const told = (language?: "tr") => [
		passwordChangedEmail({ email, server, language, reach }),
		emailChangeAskedEmail({ from: email, to: "new@example.com", server, language, reach }),
		emailChangedEmail({ from: email, to: "new@example.com", server, language, reach }),
		passwordTriesSpentEmail({ email, server, language, reach }),
		accountDeletedEmail({ email, server, language, reach }),
	];

	it("name where they can be reached, in the text and as a link, when the server has it", () => {
		for (const message of told()) {
			expect(message.text).toContain(`Whoever runs this server can be reached through: ${reach}`);
			expect(message.html).toContain(`<a href="${reach}"`);
		}
		for (const message of told("tr")) {
			expect(message.text).toContain(
				`Bu sunucuyu yöneten kişiye şu sayfadan ulaşabilirsiniz: ${reach}`,
			);
			expect(message.html).toContain(`<a href="${reach}"`);
		}
	});

	it("read as before on a server without it", () => {
		const message = passwordChangedEmail({ email, server });
		expect(message.text).not.toContain("can be reached");
		expect(message.html).not.toContain("legal-notice");
	});
});
