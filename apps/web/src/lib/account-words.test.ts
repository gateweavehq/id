import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSync } from "vite";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import tr from "../../messages/tr.json";
import { dayName, ifNotYou } from "./activity";
import { AUDIT_EVENT_TYPES, describeActivity } from "./audit-event";
import { onlyOwnerWords, RUNS_THE_SERVER } from "./delete-account";
import { describeBrowser, describeDevice, sayDevice } from "./device";
import { passkeyFailure } from "./passkey-errors";
import type { Phrase } from "./phrase";
import { fill } from "./phrase";
import {
	signedInWith,
	TWO_FACTORS_TO_ADD_A_PASSKEY,
	TWO_FACTORS_TO_ADD_AN_AUTHENTICATOR,
	TWO_FACTORS_TO_CHANGE_TWO_FACTOR,
	TWO_FACTORS_TO_REMOVE_A_PASSKEY,
} from "./sign-in-method";
import { signInSummary } from "./sign-in-summary";
import { workspaceCounts } from "./workspace";

/** The files of the account page that are shown in the page's language. */
const TRANSLATED = [
	"routes/account.tsx",
	"components/account-activity.tsx",
	"components/account-apps.tsx",
	"components/account-delete.tsx",
	"components/account-email.tsx",
	"components/account-passkeys.tsx",
	"components/account-password.tsx",
	"components/account-profile.tsx",
	"components/account-section.tsx",
	"components/account-sessions.tsx",
	"components/account-sign-in.tsx",
	"components/account-two-factor.tsx",
	"components/account-workspaces.tsx",
	"components/confirm-factor.tsx",
];

/** Words of ours that are the same in every language. */
const NAMES = new Set(["GitHub"]);

/** Attributes whose text a person reads or hears, which must not be written in place. */
const SPOKEN = new Set(["alt", "aria-label", "label", "message", "placeholder", "title"]);

const turkish = new Map(
	Object.entries(en).map(([key, words]) => [words, (tr as Record<string, string>)[key]]),
);

/** Turkish for `words`, and a failed test without one. */
const inTurkish: Phrase = (words, values) => {
	const said = turkish.get(words);
	if (said === undefined) throw new Error(`No Turkish for: ${words}`);
	return fill(said, values);
};

// What this looks at of the syntax tree that Vite's parser gives (ESTree).
interface Node {
	type: string;
	[key: string]: unknown;
}

function isNode(value: unknown): value is Node {
	return typeof value === "object" && value !== null && "type" in value;
}

/** The words of a string written in place, or the start of a template. */
function written(node: unknown): string | undefined {
	if (!isNode(node)) return undefined;
	if (node.type === "Literal" && typeof node.value === "string") return node.value;
	if (node.type === "TemplateLiteral") {
		const [head] = node.quasis as { value: { cooked: string } }[];
		return head?.value.cooked;
	}
	return undefined;
}

/** What in `file` would stay English on a Turkish page. */
function untranslated(file: string, code: string): string[] {
	const found: string[] = [];
	const visit = (node: Node) => {
		if (node.type === "ImportDeclaration") return;
		if (node.type === "JSXText" && /\p{L}/u.test(node.value as string)) {
			found.push(`text: ${(node.value as string).trim()}`);
		}
		if (node.type === "JSXAttribute" && SPOKEN.has((node.name as { name: string }).name)) {
			let value = node.value as Node | null;
			if (value?.type === "JSXExpressionContainer") value = value.expression as Node;
			const words = written(value);
			if (words !== undefined) found.push(`attribute: ${words}`);
		}
		if (
			node.type === "CallExpression" &&
			["t", "say", "sayText"].includes((node.callee as { name?: string }).name ?? "")
		) {
			for (const argument of node.arguments as Node[]) {
				const words = written(argument);
				if (words !== undefined && !turkish.has(words)) found.push(`no Turkish: ${words}`);
			}
		}
		// A sentence kept in a constant or a list, and shown later.
		const words = written(node);
		if (words !== undefined && /^\p{Lu}\p{Ll}/u.test(words)) {
			if (!turkish.has(words) && !NAMES.has(words)) found.push(`string: ${words}`);
		}
		for (const child of Object.values(node)) {
			for (const each of Array.isArray(child) ? child : [child]) if (isNode(each)) visit(each);
		}
	};
	const { program, errors } = parseSync(file, code);
	expect(errors).toEqual([]);
	visit(program as unknown as Node);
	return found;
}

describe("the account page's words", () => {
	it.each(TRANSLATED)("are all there in Turkish: %s", (file) => {
		const code = readFileSync(resolve(import.meta.dirname, "..", file), "utf8");
		expect(untranslated(file, code)).toEqual([]);
	});

	it("notices words that are missing", () => {
		const code = `const A = () => <p title="Some title">Words {t("Not there")}</p>;`;
		expect(untranslated("a.tsx", code)).toEqual([
			"attribute: Some title",
			"string: Some title",
			"text: Words",
			"no Turkish: Not there",
			"string: Not there",
		]);
	});

	it("include every way of signing in", () => {
		const bools = [false, true];
		for (const password of bools)
			for (const authenticator of bools)
				for (const passkeys of [0, 1, 3])
					for (const github of bools)
						for (const offered of bools)
							for (const addPasskeys of bools) {
								const has = { password, authenticator, passkeys, github };
								const on = { passkeys: offered, addPasskeys, github: offered };
								expect(() => signInSummary(has, on, inTurkish)).not.toThrow();
							}
	});

	// What is said by a name the scan above cannot follow: a failure's words, chosen elsewhere.
	it("include why a passkey did not work", () => {
		for (const code of [
			"SESSION_NOT_FRESH",
			TWO_FACTORS_TO_ADD_A_PASSKEY.code,
			TWO_FACTORS_TO_REMOVE_A_PASSKEY.code,
			"ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED",
			"PASSKEY_NOT_FOUND",
			"ANOTHER",
		]) {
			expect(() => inTurkish(passkeyFailure(Object.assign({}, { code })))).not.toThrow();
		}
		for (const { message } of [
			TWO_FACTORS_TO_ADD_A_PASSKEY,
			TWO_FACTORS_TO_ADD_AN_AUTHENTICATOR,
			TWO_FACTORS_TO_CHANGE_TWO_FACTOR,
			TWO_FACTORS_TO_REMOVE_A_PASSKEY,
		]) {
			expect(() => inTurkish(message)).not.toThrow();
		}
	});

	it("quote the sign-in page's link as that page shows it", () => {
		const stale = turkish.get(
			'You signed in a while ago. Sign out and sign in again, then add your password here, or use "Forgot password?" on the sign-in page.',
		);
		expect(stale).toContain(`"${tr.login_forgot_password}"`);
	});

	it("include every row of the activity log", () => {
		const details = [null, "{}", "password", "passkey", "github", "code", "totp", "recovery_code"];
		details.push("single", "others", "everywhere", "first", "link", "removed", "operator", "open");
		details.push("domain", "authorization+two_factor", "old@example.com");
		for (const role of ["owner", "admin", "member"]) {
			details.push(JSON.stringify({ role, workspace: "Acme", group: "Design", required: true }));
		}
		details.push(JSON.stringify({ groups: [] }), JSON.stringify({ groups: ["Design"] }));
		for (const type of AUDIT_EVENT_TYPES)
			for (const detail of details)
				for (const byOther of [false, true])
					for (const other of [null, "Grace"]) {
						const event = { id: "1", at: 0 as never, type, app: null, ip: null, device: null };
						expect(() =>
							describeActivity({ ...event, detail, byOther, other }, inTurkish),
						).not.toThrow();
					}
	});

	it("include the rest of the sessions and the activity", () => {
		for (const method of ["password", "passkey", "github", "code", "totp", "recovery_code"]) {
			expect(() => inTurkish(signedInWith(method) ?? "")).not.toThrow();
		}
		expect(() => inTurkish(signedInWith("invitation") ?? "")).not.toThrow();
		for (const agent of ["", "Firefox/1", "(Windows)", "Chrome/1 (Windows)"]) {
			expect(() => describeBrowser(agent, inTurkish)).not.toThrow();
			expect(() => sayDevice(describeDevice(agent), inTurkish)).not.toThrow();
		}
		expect(sayDevice("Chrome on Windows", inTurkish)).toBe("Windows üzerinde Chrome");
		for (const concern of ["alarm", "notice"] as const) {
			for (const hasPassword of [false, true]) {
				expect(() => ifNotYou(concern, hasPassword, inTurkish)).not.toThrow();
			}
		}
		const now = new Date(2026, 10, 16);
		expect(dayName(now, now, "tr-TR", inTurkish)).toBe("Bugün");
		expect(dayName(new Date(2026, 10, 15), now, "tr-TR", inTurkish)).toBe("Dün");
	});

	it("include what stands in the way of deleting an account", () => {
		expect(() => inTurkish(RUNS_THE_SERVER.message)).not.toThrow();
		for (const names of [["Acme"], ["Acme", "Beta"]]) {
			expect(() => onlyOwnerWords(names, inTurkish)).not.toThrow();
		}
		expect(onlyOwnerWords(["Acme"])).toBe(
			"You are the only owner of Acme. Make someone else an owner, or delete it, first.",
		);
	});

	it("include how many workspaces there are", () => {
		for (const workspaces of [0, 1, 2]) {
			for (const invitations of [0, 1, 2]) {
				expect(() => workspaceCounts(workspaces, invitations, inTurkish)).not.toThrow();
			}
		}
		expect(workspaceCounts(2, 1)).toBe("You are in 2 workspaces. 1 invitation is waiting for you.");
	});
});

describe("what the server and its libraries answer", () => {
	it("names both addresses of a change", () => {
		const event = {
			id: "1",
			at: new Date(),
			type: "email_changed",
			app: null,
			ip: null,
			device: null,
			detail: "old@example.org to new@example.org",
		};
		expect(describeActivity(event, inTurkish)).toBe(
			"Adresi değiştirdiniz: old@example.org → new@example.org",
		);
		expect(describeActivity(event)).toBe(
			"Changed the address from old@example.org to new@example.org",
		);
	});

	it("has Turkish for a password that is too long and for a stale two-factor form", () => {
		expect(turkish.get("Password too long")).toContain("128");
		expect(turkish.get("Two factor isn't enabled")).toBeDefined();
	});
});
