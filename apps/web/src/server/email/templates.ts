import { roleName } from "../../lib/workspace";
import type { Language } from "../preferred-language";
import type { Email } from "./mailer";

/** An email before it is addressed. */
export type Message = Omit<Email, "to">;

const PRODUCT = "Gateweave ID";

export function passwordResetEmail({
	url,
	language,
}: {
	url: string;
	language?: Language;
}): Message {
	if (language === "tr") {
		return compose({
			language,
			subject: `${PRODUCT} parolanızı sıfırlayın`,
			heading: "Parolanızı sıfırlayın",
			body: [
				`Birisi ${PRODUCT} hesabınızın parolasının sıfırlanmasını istedi. Bunu siz istediyseniz aşağıdan yeni bir parola seçin. Bağlantı bir saat geçerlidir ve bir kez kullanılır.`,
				"Parolayı sıfırladığınızda tüm cihazlarda oturumunuz kapanır.",
			],
			action: { label: "Yeni parola seçin", url },
			footer: "Bunu siz istemediyseniz bu e-postayı dikkate almayın. Parolanız aynı kalır.",
		});
	}
	return compose({
		subject: `Reset your ${PRODUCT} password`,
		heading: "Reset your password",
		body: [
			`Someone asked to reset the password of your ${PRODUCT} account. If it was you, choose a new password below. The link works for one hour, once.`,
			"Resetting it signs you out on every device.",
		],
		action: { label: "Choose a new password", url },
		footer: "If you did not ask for this, ignore this email. Your password stays as it is.",
	});
}

export function signUpCodeEmail({
	code,
	minutes,
	email,
	language,
}: {
	code: string;
	minutes: number;
	/** Whoever reads several addresses in one inbox should know which one this is about. */
	email: string;
	language?: Language;
}): Message {
	if (language === "tr") {
		return compose({
			language,
			subject: `${code} ${PRODUCT} kodunuz`,
			heading: "Hesabınızı oluşturmayı tamamlayın",
			body: [
				`${email} için ${PRODUCT} hesabınızı oluşturmak üzere bu kodu girin. Kod ${minutes} dakika geçerlidir.`,
			],
			code,
			footer:
				"Bunu siz istemediyseniz bu e-postayı dikkate almayın. Kod girilmeden hiçbir şey olmaz.",
		});
	}
	return compose({
		subject: `${code} is your ${PRODUCT} code`,
		heading: "Finish creating your account",
		body: [
			`Enter this code to create your ${PRODUCT} account for ${email}. It works for ${minutes} minutes.`,
		],
		code,
		footer: "If you did not ask for this, ignore this email. Without the code, nothing happens.",
	});
}

export function accountExistsEmail({
	signInUrl,
	resetUrl,
	language,
}: {
	signInUrl: string;
	resetUrl: string;
	language?: Language;
}): Message {
	if (language === "tr") {
		return compose({
			language,
			subject: `Zaten bir ${PRODUCT} hesabınız var`,
			heading: "Zaten bir hesabınız var",
			body: [
				`Birisi bu adresle bir ${PRODUCT} hesabı oluşturmaya çalıştı, ancak bu adresin zaten bir hesabı var; bu yüzden girilecek bir kod yok.`,
				`Parolanızı mı unuttunuz? Yeni bir parola seçin: ${resetUrl}`,
			],
			action: { label: "Giriş yapın", url: signInUrl },
			footer: "Bunu siz yapmadıysanız bu e-postayı dikkate almayın. Hiçbir şey değişmedi.",
		});
	}
	return compose({
		subject: `You already have a ${PRODUCT} account`,
		heading: "You already have an account",
		body: [
			`Someone tried to create a ${PRODUCT} account with this address, but it already has one, so there is no code to enter.`,
			`Forgot your password? Choose a new one: ${resetUrl}`,
		],
		action: { label: "Sign in", url: signInUrl },
		footer: "If this was not you, ignore this email. Nothing has changed.",
	});
}

/**
 * Goes to an address no member needs to have proven, so it says as little as it can in words someone
 * else chose: a workspace's name, which has rules of its own, and the address of whoever sent it, which
 * they had to prove. The subject holds neither, so it cannot be turned into an advertisement.
 */
export function workspaceInvitationEmail({
	url,
	workspace,
	inviter,
	role,
	email,
	days,
	twoFactorSetupUrl,
	language,
}: {
	url: string;
	workspace: string;
	inviter: string;
	role: string;
	email: string;
	days: number;
	/** Only set when this workspace requires a second factor to use its apps. */
	twoFactorSetupUrl?: string;
	language?: Language;
}): Message {
	if (language === "tr") {
		const as = TURKISH_ROLES[roleName(role)] ?? role;
		return compose({
			language,
			subject: `${PRODUCT} çalışma alanı daveti`,
			heading: "Bir çalışma alanına davet edildiniz",
			body: [
				`${inviter} sizi ${PRODUCT} üzerindeki "${workspace}" çalışma alanına ${as} olarak davet etti.`,
				`Kabul etmek için şu adresle giriş yapın veya hesap oluşturun: ${email}. Davet ${days} gün geçerlidir.`,
				...(twoFactorSetupUrl
					? [
							`Bu çalışma alanına bağlı uygulamaları açmadan önce mevcut geçiş anahtarınızla ya da parolanız ve doğrulama uygulamanızdaki kodla giriş yapın. İkisi de yoksa katıldıktan sonra ${twoFactorSetupUrl} adresinde bir geçiş anahtarı ekleyin veya iki adımlı girişi açın, ardından yeniden giriş yapın. Yalnızca GitHub ile giriş bu koşulu karşılamaz.`,
						]
					: []),
			],
			action: { label: "Daveti görün", url },
			footer:
				"Bu kişiyi tanımıyorsanız bu e-postayı dikkate almayın. Siz kabul etmedikçe hiçbir şey olmaz.",
		});
	}
	return compose({
		subject: `An invitation to a ${PRODUCT} workspace`,
		heading: "You have been invited to a workspace",
		body: [
			`${inviter} invited you to the workspace "${workspace}" on ${PRODUCT}, as ${roleName(role).toLowerCase()}.`,
			`To accept, sign in or create an account with this address: ${email}. The invitation works for ${days} days.`,
			...(twoFactorSetupUrl
				? [
						`Before opening this workspace's connected apps, sign in with your existing passkey or with your password and authenticator code. If you have neither, after joining add a passkey or turn on two-factor sign-in at ${twoFactorSetupUrl}, then sign in again. GitHub sign-in alone does not meet this requirement.`,
					]
				: []),
		],
		action: { label: "See the invitation", url },
		footer: "If you do not know this person, ignore this email. Nothing happens unless you accept.",
	});
}

/** Who runs this server vouching for an address. Its link is an account, so nothing else carries it. */
export function serverInvitationEmail({
	url,
	inviter,
	email,
	days,
	language,
}: {
	url: string;
	inviter: string;
	email: string;
	days: number;
	language?: Language;
}): Message {
	if (language === "tr") {
		return compose({
			language,
			subject: `${PRODUCT} daveti`,
			heading: "Davet edildiniz",
			body: [
				`${inviter} sizi ${new URL(url).host} adresindeki ${PRODUCT} sunucusunda şu adresle hesap oluşturmaya davet etti: ${email}.`,
				`Bağlantı bir kez kullanılır ve ${days} gün geçerlidir.`,
			],
			action: { label: "Hesabınızı oluşturun", url },
			footer:
				"Bu kişiyi tanımıyorsanız bu e-postayı dikkate almayın. Siz bağlantıyı kullanmadıkça hiçbir şey olmaz.",
		});
	}
	return compose({
		subject: `An invitation to ${PRODUCT}`,
		heading: "You have been invited",
		body: [
			`${inviter} invited you to make an account on the ${PRODUCT} server at ${new URL(url).host}, with this address: ${email}.`,
			`The link works once, for ${days} days.`,
		],
		action: { label: "Make your account", url },
		footer:
			"If you do not know this person, ignore this email. Nothing happens unless you use the link.",
	});
}

/** To whoever changed their password, so that someone who did not hears of it. */
export function passwordChangedEmail({
	email,
	server,
	language,
	reach,
}: {
	email: string;
	/** This server's origin: a notice names it, and links the page it sends someone to. */
	server: string;
	language?: Language;
	/** Where whoever runs this server can be reached, when it is set up: its legal notice. */
	reach?: string;
}): Message {
	const { host, reset } = pagesOf(server, email);
	if (language === "tr") {
		return compose({
			reach,
			language,
			subject: `${PRODUCT} parolanız değiştirildi`,
			heading: "Parolanız değiştirildi",
			body: [
				`${host} üzerindeki ${email} adresine ait ${PRODUCT} hesabının parolası, hesapta açık olan bir oturumdan değiştirildi. Bu hesabın diğer tüm oturumları kapatıldı.`,
			],
			action: { label: "Parolanızı sıfırlayın", url: reset },
			footer:
				"Bunu siz yapmadıysanız parolanızı sıfırlayın (bu, diğer herkesin oturumunu kapatır) ve bu sunucuyu yöneten kişiye haber verin.",
		});
	}
	return compose({
		reach,
		subject: `Your ${PRODUCT} password was changed`,
		heading: "Your password was changed",
		body: [
			`The password of the ${PRODUCT} account for ${email} on ${host} was changed, from a session signed in to it. Every other session of this account is signed out.`,
		],
		action: { label: "Reset your password", url: reset },
		footer:
			"If this was not you, reset your password, which signs everyone else out, and tell whoever runs this server.",
	});
}

/** To the new address, for the code that shows its mailbox is the person's. */
export function emailChangeCodeEmail({
	code,
	minutes,
	email,
	language,
}: {
	code: string;
	minutes: number;
	email: string;
	language?: Language;
}): Message {
	if (language === "tr") {
		return compose({
			language,
			subject: `${code} yeni ${PRODUCT} adresinizi doğrulama kodunuz`,
			heading: "Yeni adresinizi doğrulayın",
			body: [
				`${PRODUCT} hesabınız için ${email} adresini kullanmak üzere bu kodu hesap sayfanıza girin. Kod ${minutes} dakika geçerlidir.`,
			],
			code,
			footer:
				"Bunu siz istemediyseniz bu e-postayı dikkate almayın: kod girilmeden hiçbir şey değişmez.",
		});
	}
	return compose({
		subject: `${code} is your code to confirm your new ${PRODUCT} address`,
		heading: "Confirm your new address",
		body: [
			`Enter this code on your account page to use ${email} for your ${PRODUCT} account. It works for ${minutes} minutes.`,
		],
		code,
		footer: "If you did not ask for this, ignore it: nothing changes without the code.",
	});
}

/** To the address an account has, when a change is asked for. */
export function emailChangeAskedEmail({
	from,
	to,
	server,
	language,
	reach,
}: {
	from: string;
	to: string;
	server: string;
	language?: Language;
	/** Where whoever runs this server can be reached, when it is set up: its legal notice. */
	reach?: string;
}): Message {
	const { host, reset } = pagesOf(server, from);
	if (language === "tr") {
		return compose({
			reach,
			language,
			subject: `Birisi ${PRODUCT} adresinizi değiştirmek istedi`,
			heading: "Adresinizin değiştirilmesi istendi",
			body: [
				`${host} üzerindeki ${from} adresine ait ${PRODUCT} hesabında oturum açmış biri, adresin ${to} olarak değiştirilmesini istedi. Oraya gönderilen kod girilmeden hiçbir şey değişmez.`,
			],
			action: { label: "Parolanızı sıfırlayın", url: reset },
			footer:
				"Bunu siz yapmadıysanız hemen parolanızı sıfırlayın (bu, diğer herkesin oturumunu kapatır) ve bu sunucuyu yöneten kişiye haber verin.",
		});
	}
	return compose({
		reach,
		subject: `Someone asked to change your ${PRODUCT} address`,
		heading: "A change of your address was asked for",
		body: [
			`Someone signed in to the ${PRODUCT} account for ${from} on ${host} asked to change its address to ${to}. Nothing changes unless the code sent there is entered.`,
		],
		action: { label: "Reset your password", url: reset },
		footer:
			"If this was not you, reset your password now, which signs everyone else out, and tell whoever runs this server.",
	});
}

/** To the address an account has left. */
export function emailChangedEmail({
	from,
	to,
	server,
	language,
	reach,
}: {
	from: string;
	to: string;
	server: string;
	language?: Language;
	/** Where whoever runs this server can be reached, when it is set up: its legal notice. */
	reach?: string;
}): Message {
	const { host } = new URL(server);
	if (language === "tr") {
		return compose({
			reach,
			language,
			subject: `${PRODUCT} adresiniz değiştirildi`,
			heading: "Adresiniz değiştirildi",
			body: [
				`${host} üzerindeki ${from} adresine ait ${PRODUCT} hesabının adresi artık ${to}. Hesabın diğer tüm oturumları kapatıldı.`,
			],
			footer: "Bunu siz yapmadıysanız bu sunucuyu yöneten kişiye haber verin.",
		});
	}
	return compose({
		reach,
		subject: `Your ${PRODUCT} address was changed`,
		heading: "Your address was changed",
		body: [
			`The ${PRODUCT} account for ${from} on ${host} now has the address ${to}. Every other session of the account is signed out.`,
		],
		footer: "If this was not you, tell whoever runs this server.",
	});
}

/** To an address with an account, when another account asked to move to it. */
export function emailChangeTakenEmail({
	server,
	language,
}: {
	server: string;
	language?: Language;
}): Message {
	const { host } = new URL(server);
	if (language === "tr") {
		return compose({
			language,
			subject: `Birisi bir ${PRODUCT} hesabını adresinize taşımak istedi`,
			heading: "Zaten bir hesabınız var",
			body: [
				`Birisi ${host} üzerindeki bir ${PRODUCT} hesabını bu adrese taşımaya çalıştı, ancak bu adresin zaten bir hesabı var; bu yüzden girilecek bir kod yok ve hiçbir şey değişmedi.`,
			],
			footer: "Bunu siz yapmadıysanız bu e-postayı dikkate almayabilirsiniz.",
		});
	}
	return compose({
		subject: `Someone tried to move a ${PRODUCT} account to your address`,
		heading: "You already have an account",
		body: [
			`Someone tried to move a ${PRODUCT} account on ${host} to this address, but it already has one, so there is no code to enter and nothing changed.`,
		],
		footer: "If this was not you, you can ignore it.",
	});
}

/** To someone whose tries at their password ran out, which may not have been them. */
export function passwordTriesSpentEmail({
	email,
	server,
	language,
	reach,
}: {
	email: string;
	server: string;
	language?: Language;
	/** Where whoever runs this server can be reached, when it is set up: its legal notice. */
	reach?: string;
}): Message {
	// Named and not linked: someone who reads this may be under attack.
	const { host } = new URL(server);
	if (language === "tr") {
		return compose({
			reach,
			language,
			subject: `${PRODUCT} parolanız için çok fazla deneme yapıldı`,
			heading: "Parolanız için çok fazla deneme yapıldı",
			body: [
				`${host} üzerindeki ${email} adresine ait ${PRODUCT} hesabında oturum açmış biri son zamanlarda çok fazla parola denedi. Şimdilik, açık bir oturumdan girilen parola doğru olsa bile reddediliyor; bu yüzden hesap sayfanızdan parolanızı ve iki adımlı giriş ayarlarınızı değiştiremezsiniz. Giriş yapmak yine çalışır ve bu hak zamanla, azar azar kendiliğinden geri gelir.`,
			],
			footer:
				'Bunu siz yapmadıysanız birinin elinde bir oturumunuzun kopyası olabilir. Hesap sayfanızda "Her yerden çıkış yap" seçeneğini seçin; bunun için parola istenmez. Parolanız varsa giriş sayfasından sıfırlayın. Sonra bu sunucuyu yöneten kişiye haber verin.',
		});
	}
	return compose({
		reach,
		subject: `Too many tries at your ${PRODUCT} password`,
		heading: "Too many tries at your password",
		body: [
			`Someone signed in to the ${PRODUCT} account for ${email} on ${host} has tried a password too many times lately. For now a password offered from a signed-in session is refused, even if it is the right one, so your password and two-factor settings can't be changed on your account page. Signing in still works, and this comes back by itself, a little at a time.`,
		],
		footer:
			'If this was not you, someone may have a copy of a session. Choose "Sign out of everything" on your account page, which asks for no password. If you have a password, reset it from the sign-in page. Then tell whoever runs this server.',
	});
}

/** Nothing here can be undone, so it says what is left to do, and what it means if it was not them. */
export function accountDeletedEmail({
	email,
	server,
	language,
	reach,
}: {
	email: string;
	server: string;
	language?: Language;
	/** Where whoever runs this server can be reached, when it is set up: its legal notice. */
	reach?: string;
}): Message {
	const { host } = new URL(server);
	if (language === "tr") {
		return compose({
			reach,
			language,
			subject: `${PRODUCT} hesabınız silindi`,
			heading: "Hesabınız silindi",
			body: [
				`${host} üzerindeki ${email} adresine ait ${PRODUCT} hesabı, hesapta açık olan bir oturumdan silindi. Geri getirilemez.`,
				"Bu hesapla giriş yaptığınız uygulamalar, hakkınızda tuttukları bilgileri saklamaya devam eder ve bazıları bir süre daha oturumunuzu açık tutabilir; bu yüzden her birindeki hesabınızı da silin.",
			],
			footer:
				"Bunu siz yapmadıysanız parolanız veya yakın tarihli bir oturumunuz başkasının elindeydi. Bu sunucuyu yöneten kişiye haber verin.",
		});
	}
	return compose({
		reach,
		subject: `Your ${PRODUCT} account was deleted`,
		heading: "Your account was deleted",
		body: [
			`The ${PRODUCT} account for ${email} on ${host} has been deleted, from a session signed in to it. It cannot be brought back.`,
			"Apps you signed in to with it keep what they already hold about you, and some may keep you signed in for a while, so delete your account in each of them too.",
		],
		footer:
			"If this was not you, someone else had your password or a recent session. Tell whoever runs this server.",
	});
}

/** The server's name, and where a password is reset. */
function pagesOf(server: string, email: string) {
	const { origin, host } = new URL(server);
	return { host, reset: `${origin}/forgot-password?${new URLSearchParams({ email })}` };
}

/** By `roleName`'s English. */
const TURKISH_ROLES: Record<string, string> = { Owner: "sahip", Admin: "yönetici", Member: "üye" };

function compose({
	language = "en",
	subject,
	heading,
	body,
	code,
	action,
	footer,
	reach,
}: {
	language?: Language;
	subject: string;
	heading: string;
	body: string[];
	code?: string;
	action?: { label: string; url: string };
	footer: string;
	/**
	 * Where whoever runs this server can be reached. A footer that says to tell them names it, so the
	 * person is not left with nowhere to write. Unset on a server without it, as before.
	 */
	reach?: string;
}): Message {
	const reachLine = reach
		? language === "tr"
			? "Bu sunucuyu yöneten kişiye şu sayfadan ulaşabilirsiniz:"
			: "Whoever runs this server can be reached through:"
		: undefined;
	const text = [
		...body,
		...(code ? [code] : []),
		...(action ? [`${action.label}: ${action.url}`] : []),
		footer,
		...(reach && reachLine ? [`${reachLine} ${reach}`] : []),
		`— ${PRODUCT}`,
	].join("\n\n");
	const paragraphs = body
		.map((line) => `<p style="margin:0 0 16px">${escapeHtml(line)}</p>`)
		.join("");
	const codeBlock = code
		? `<p style="margin:24px 0;font-size:32px;font-weight:600;letter-spacing:6px;font-variant-numeric:tabular-nums">${escapeHtml(code)}</p>`
		: "";
	const button = action
		? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:10px 16px;background:#171717;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600">${escapeHtml(action.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#525252">${language === "tr" ? "Ya da bu bağlantıyı tarayıcınıza yapıştırın:" : "Or paste this link into your browser:"}<br><span style="word-break:break-all">${escapeHtml(action.url)}</span></p>`
		: "";
	const html = `<!doctype html>
<html lang="${language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f5f5f5;color:#171717;font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #e5e5e5;border-radius:8px">
<p style="margin:0 0 24px;font-size:13px;font-weight:600;color:#525252">${PRODUCT}</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escapeHtml(heading)}</h1>
${paragraphs}
${codeBlock}
${button}
<p style="margin:24px 0 0;font-size:13px;color:#737373">${escapeHtml(footer)}</p>${reach && reachLine ? `\n<p style="margin:8px 0 0;font-size:13px;color:#737373">${escapeHtml(reachLine)} <a href="${escapeHtml(reach)}" style="color:#525252">${escapeHtml(reach)}</a></p>` : ""}
</div>
</body>
</html>`;
	return { subject: oneLine(subject), text, html };
}

function oneLine(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}
