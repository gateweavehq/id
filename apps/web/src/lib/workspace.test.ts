import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
	appName,
	can,
	comparableName,
	groupName,
	holdsWords,
	slugFrom,
	type WorkspaceRole,
	workspaceCounts,
	workspaceFailure,
	workspaceName,
	workspaceSlug,
} from "./workspace";

const everyone: { role: string }[] = [{ role: "owner" }, { role: "admin" }, { role: "member" }];

function allowed(check: (actor: { role: string }) => boolean): string[] {
	return everyone.filter(check).map(({ role }) => role);
}

describe("can", () => {
	it("lets every member see and leave", () => {
		expect(allowed((actor) => can(actor, "see"))).toEqual(["owner", "admin", "member"]);
		expect(allowed((actor) => can(actor, "leave"))).toEqual(["owner", "admin", "member"]);
	});

	it.each([
		"rename",
		"invite",
		"seeInvitations",
		"cancelInvitation",
		"manageApps",
		"manageGroups",
		"requireTwoFactor",
	] as const)("keeps %s to owners and admins", (action) => {
		expect(allowed((actor) => can(actor, action))).toEqual(["owner", "admin"]);
	});

	it("keeps deleting to owners", () => {
		expect(allowed((actor) => can(actor, "delete"))).toEqual(["owner"]);
	});

	const changes: [WorkspaceRole, WorkspaceRole, string[]][] = [
		["member", "admin", ["owner", "admin"]],
		["admin", "member", ["owner", "admin"]],
		["member", "owner", ["owner"]],
		["admin", "owner", ["owner"]],
		["owner", "admin", ["owner"]],
		["owner", "member", ["owner"]],
	];

	it.each(changes)("lets the right people make a %s into a %s", (role, to, who) => {
		expect(allowed((actor) => can(actor, "changeRole", { role, to }))).toEqual(who);
	});

	it.each([
		["member", ["owner", "admin"]],
		["admin", ["owner", "admin"]],
		["owner", ["owner"]],
	] as const)("lets the right people remove a %s", (role, who) => {
		expect(allowed((actor) => can(actor, "removeMember", { role }))).toEqual(who);
	});

	it("gives someone with no place in the workspace nothing", () => {
		expect(can(null, "see")).toBe(false);
		expect(can(null, "leave")).toBe(false);
		expect(can(null, "removeMember", { role: "member" })).toBe(false);
	});

	it("gives a role it has not heard of nothing, as rights are granted by name", () => {
		for (const role of ["", "Owner", "owner,admin", "billing"]) {
			const actor = { role };
			expect(can(actor, "see")).toBe(false);
			expect(can(actor, "rename")).toBe(false);
			expect(can(actor, "delete")).toBe(false);
			expect(can(actor, "changeRole", { role: "member", to: "admin" })).toBe(false);
			expect(can(actor, "removeMember", { role: "member" })).toBe(false);
		}
	});
});

describe("a workspace's name", () => {
	it.each([
		"Acme",
		"Acme Inc.",
		"Çay & Kahve",
		"Dr. Smith",
		"Acme v2.0",
		"St. John's",
		"J.R.R. Fans",
		"U.S.A. Team",
		"Vue.js v1.2.3.4",
		"Smith & Co. (e.g. us)",
		"Node.js team",
		"می\u200Cخواهم",
		"👨\u200D👩\u200D👧 Family",
	])("takes %s", (name) => {
		expect(v.is(workspaceName, name)).toBe(true);
	});

	it.each([
		["nothing", ""],
		["too much", "x".repeat(61)],
		["space around it", " Acme "],
		["a link", "Win at https://evil.test"],
		["a www address", "Verify at www.evil.example"],
		["a bare address", "evil.com"],
		["a bare address that ends in a mark", "हिन्दी.com"],
		["a school's address", "school.edu"],
		["an address with a path", "go to evil.pizza/win"],
		["a country address", "Log in: acme.co.uk"],
		["a mail address", "help@acme.io"],
		["a number address", "see 192.168.0.1"],
		["a full-width dot", "evil\uFF0Ecom"],
		["a joiner in an address", "evil.\u200Dcom"],
		["a punycode address", "evil.xn--p1ai"],
		["an address in another script", "сайт.рф"],
		["a new line", "Acme\nFree money"],
		["a right-to-left override", "Acme‮test"],
		["a character that hides", "Ac​me"],
	])("refuses %s", (_case, name) => {
		expect(v.is(workspaceName, name)).toBe(false);
	});
});

describe("a group's name", () => {
	it.each([
		"Sales",
		"Satış Ekibi",
		"R&D",
		"Node.js team",
		"2026",
		"می\u200Cخواهم",
		"Gateweave fans",
	])("takes %s", (name) => {
		expect(v.is(groupName, name)).toBe(true);
	});

	it.each([
		["nothing", ""],
		["too much", "x".repeat(61)],
		["space around it", " Sales "],
		["a new line", "Sales\nFree money"],
		["a right-to-left override", "Sales\u202Etest"],
		["a character that hides", "Sa\u200Bles"],
		["nothing to match on", "!!!"],
		["only an emoji", "🎉"],
	])("refuses %s", (_case, name) => {
		expect(v.is(groupName, name)).toBe(false);
	});
});

describe("names people would take for ours", () => {
	it.each([
		"Gateweave",
		"GATEWEAVE id",
		"Gate weave",
		"Gate-Weave Security",
		"Ｇａｔｅｗｅａｖｅ",
		"The gateweave team",
	])("keeps %s from a workspace and from an app", (name) => {
		expect(v.is(workspaceName, name)).toBe(false);
		expect(v.is(appName, name)).toBe(false);
	});

	it.each(["Gate", "Weave", "Gatehouse", "Field Notes"])("leaves %s alone", (name) => {
		expect(v.is(workspaceName, name)).toBe(true);
	});
});

describe("comparableName", () => {
	it.each([
		["Gateweave", "gateweave"],
		["GATE-WEAVE", "gateweave"],
		["  gate  weave! ", "gateweave"],
		["Ｇａｔｅｗｅａｖｅ", "gateweave"],
	])("reads %s as %s", (name, comparable) => {
		expect(comparableName(name)).toBe(comparable);
	});

	it("keeps letters of other alphabets, so names in them can differ", () => {
		expect(comparableName("Çizelge")).not.toBe(comparableName("Takvim"));
		expect(comparableName("カレンダー")).not.toBe("");
	});

	it.each([
		["ฝ่ายกิน", "ฝ่ายกัน"],
		["ป้า", "ป่า"],
		["काम", "कम"],
		["दिन", "दीन"],
	])("tells %s from %s, which differ only in a mark", (one, other) => {
		expect(comparableName(one)).not.toBe(comparableName(other));
	});

	it.each([
		["İZMİR", "izmir"],
		["q\u0301", "q"],
		["مُحَمَّد", "محمد"],
		["葛\u{E0100}", "葛"],
		["Gate\u0E34weave", "gateweave"],
		["Gate-\u093Fweave", "gateweave"],
	])("takes what does not tell names apart out of %s", (name, comparable) => {
		expect(comparableName(name)).toBe(comparable);
	});
});

describe("a workspace's address", () => {
	it.each(["ab", "acme", "acme-inc", "a1-b2", "x".repeat(40)])("takes %s", (slug) => {
		expect(v.is(workspaceSlug, slug)).toBe(true);
	});

	it.each(["", "a", "Acme", "-acme", "acme-", "ac--me", "ac me", "ac_me", "x".repeat(41), "../x"])(
		"refuses %s",
		(slug) => {
			expect(v.is(workspaceSlug, slug)).toBe(false);
		},
	);
});

describe("slugFrom", () => {
	it.each([
		["Acme Inc.", "acme-inc"],
		["  Çay & Kahve  ", "cay-kahve"],
		["Kapı İşleri", "kapi-isleri"],
		["Işık Yazılım", "isik-yazilim"],
		["Đặng Văn", "dang-van"],
		["Straße", "strasse"],
		["\u01fern", "orn"],
		["Søren Łukasz Æther Œuvre Þór", "soren-lukasz-aether-oeuvre-thor"],
		["Node.js", "node-js"],
		["日本語", ""],
		["x".repeat(60), "x".repeat(40)],
		[`${"x".repeat(39)} y`, "x".repeat(39)],
	])("makes an address of %s", (name, slug) => {
		expect(slugFrom(name)).toBe(slug);
	});
});

describe("workspaceFailure", () => {
	it("speaks of workspaces where the plugin speaks of organizations", () => {
		expect(
			workspaceFailure({
				code: "ORGANIZATION_ALREADY_EXISTS",
				message: "Organization already exists",
			}),
		).toBe("That address is taken. Try another.");
	});

	it("keeps words it has none of its own for", () => {
		expect(workspaceFailure({ code: "LAST_OWNER", message: "A workspace needs an owner." })).toBe(
			"A workspace needs an owner.",
		);
		expect(workspaceFailure({})).toBe("Something went wrong");
	});
});

describe("workspaceCounts", () => {
	it.each([
		[0, 0, "You are in no workspaces yet."],
		[1, 0, "You are in 1 workspace."],
		[3, 0, "You are in 3 workspaces."],
		[0, 1, "You are in no workspaces yet. 1 invitation is waiting for you."],
		[2, 4, "You are in 2 workspaces. 4 invitations are waiting for you."],
	])("says %i and %i in words", (workspaces, invitations, words) => {
		expect(workspaceCounts(workspaces, invitations)).toBe(words);
	});
});

describe("holdsWords", () => {
	const person = ["Özge Şahin", "ozge.sahin@example.com"];

	it.each([
		["sahin ozge", person],
		["ŞAHİN example.com", person],
		["ใจดี สมชาย", ["สมชาย ใจดี"]],
		["小明 王", ["王 小明"]],
		["", person],
		["  ", person],
	])("finds %j", (search, texts) => {
		expect(holdsWords(search, texts)).toBe(true);
	});

	it.each([
		["sahin nobody", person],
		// A Thai tone mark tells words apart.
		["ป่า", ["ปา"]],
	])("does not find %j", (search, texts) => {
		expect(holdsWords(search, texts)).toBe(false);
	});
});
