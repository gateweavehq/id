import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import tr from "../../messages/tr.json";
import { sayIn, sayWith } from "./say";

/** What the server answers in a library's words, so no file of ours has them. */
const FROM_LIBRARIES = new Set([
	en.login_wrong_password,
	en.login_email_not_verified,
	en.login_too_many_requests,
	en.login_passkey_failed,
	en.account_password_too_long,
	en.account_factor_not_on,
]);

describe("sayIn", () => {
	it("leaves words without a translation as they are", () => {
		const say = sayIn({ Reload: "Yenile" });
		expect(say("Reload")).toBe("Yenile");
		expect(say("Something new")).toBe("Something new");
		expect(say("constructor")).toBe("constructor");
		expect(say(null)).toBe(null);
	});
});

describe("sayWith", () => {
	const text = (node: unknown) =>
		renderToStaticMarkup(createElement(Fragment, null, node as ReactNode));

	it("puts the value where the translation has it", () => {
		const say = sayIn({ [en.reset_sent]: tr.reset_sent });
		const email = createElement("b", null, "ada@example.org");
		const said = text(sayWith(say, en.reset_sent, { email }));
		expect(said.startsWith("<b>ada@example.org</b> adresine ait bir hesap varsa")).toBe(true);
		expect(said).not.toContain("{email}");
	});

	it("keeps the English order without a translation, and a name it has no value for", () => {
		const said = text(
			sayWith(sayIn({}), "We sent a code to {email}. Ask {someone}.", {
				email: "ada@example.org",
			}),
		);
		expect(said).toBe("We sent a code to ada@example.org. Ask {someone}.");
	});
});

describe("the words of the pages around signing in", () => {
	it("are all there in Turkish", () => {
		expect(Object.keys(tr)).toEqual(Object.keys(en));
	});

	it("are found by one English each, with the same places for values in both languages", () => {
		const places = (words: string) => (words.match(/\{\w+\}/g) ?? []).sort();
		const english = Object.values(en);
		expect(english.filter((words, index) => english.indexOf(words) !== index)).toEqual([]);
		for (const [key, words] of Object.entries(en)) {
			expect(places((tr as Record<string, string>)[key] ?? ""), key).toEqual(places(words));
		}
	});

	it("are found by the English the code has, so a change there has to be made here too", () => {
		const src = resolve(import.meta.dirname, "..");
		const code = readdirSync(src, { recursive: true, encoding: "utf8" })
			.filter((file) => /\.tsx?$/.test(file) && !/\.test\.|^paraglide/.test(file))
			.map((file) => readFileSync(join(src, file), "utf8"))
			.join("\n");
		const missing = Object.values(en).filter(
			// In single quotes where the words have double ones of their own.
			(words) =>
				!FROM_LIBRARIES.has(words) && !code.includes(`"${words}"`) && !code.includes(`'${words}'`),
		);
		expect(missing).toEqual([]);
	});
});
