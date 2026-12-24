import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import tr from "../../messages/tr.json";
import { sayIn } from "./say";

/** What the server answers in a library's words, so no file of ours has them. */
const FROM_LIBRARIES = new Set([
	en.login_wrong_password,
	en.login_email_not_verified,
	en.login_too_many_requests,
	en.login_passkey_failed,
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

describe("the sign-in page's words", () => {
	it("are all there in Turkish", () => {
		expect(Object.keys(tr)).toEqual(Object.keys(en));
	});

	it("are found by the English the code has, so a change there has to be made here too", () => {
		const src = resolve(import.meta.dirname, "..");
		const code = readdirSync(src, { recursive: true, encoding: "utf8" })
			.filter((file) => /\.tsx?$/.test(file) && !/\.test\.|^paraglide/.test(file))
			.map((file) => readFileSync(join(src, file), "utf8"))
			.join("\n");
		const missing = Object.values(en).filter(
			(words) => !FROM_LIBRARIES.has(words) && !code.includes(`"${words}"`),
		);
		expect(missing).toEqual([]);
	});
});
