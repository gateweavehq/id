import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { CLIENT_AUTH_METHODS } from "../server/auth/app-row";
import { allowEntry, allowNote } from "./allow-entry";
import {
	array,
	boolean,
	check,
	email,
	maxLength,
	minLength,
	object,
	picklist,
	pipe,
	record,
	strictObject,
	string,
	unknown,
} from "./schema";
import {
	appName,
	groupName,
	INVITED_ROLES,
	WORKSPACE_ROLES,
	workspaceName,
	workspaceSlug,
} from "./workspace";
import * as zodAllow from "./zod-reference/allow-entry";
import { bodies as zodBodies } from "./zod-reference/bodies";
import * as zodWorkspace from "./zod-reference/workspace";

/**
 * The move from zod to Valibot must change nothing anyone can see. ID shows the first problem with a
 * request on its pages and in its API's answers, and better-call joins all of them, so both
 * libraries have to agree on whether a value passes, on what it becomes, and on every problem in
 * order: its place and its words. Each case is a real value with a few seeded random changes.
 */

type ZodIssue = { path: PropertyKey[]; message: string };
type Parser = {
	safeParse(input: unknown): { success: boolean; data?: unknown; error?: { issues: ZodIssue[] } };
};

interface Seen {
	ok: boolean;
	output?: unknown;
	problems?: string[];
}

const line = (path: readonly PropertyKey[], message: string) =>
	`${path.map(String).join(".")} | ${message}`;

function byZod(schema: Parser, input: unknown): Seen {
	const read = schema.safeParse(structuredClone(input));
	if (read.success) return { ok: true, output: read.data };
	return { ok: false, problems: (read.error?.issues ?? []).map((i) => line(i.path, i.message)) };
}

function byValibot(schema: v.GenericSchema, input: unknown): Seen {
	const read = v.safeParse(schema, structuredClone(input));
	if (read.success) return { ok: true, output: read.output };
	return {
		ok: false,
		problems: read.issues.map((i) =>
			line(
				(i.path ?? []).map((item) => item.key as PropertyKey),
				i.message,
			),
		),
	};
}

/** A small seeded generator, so a failing case can be found again by its number. */
function random(seed: number) {
	let state = seed >>> 0 || 1;
	const next = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) / 4_294_967_296;
	};
	return {
		next,
		pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
	};
}

const REPLACEMENTS: readonly unknown[] = Object.freeze([
	undefined,
	null,
	"",
	" ",
	"  padded  ",
	"x",
	"Tea",
	"tea-room",
	"Tea Room",
	"a".repeat(41),
	"a".repeat(61),
	"a".repeat(101),
	"a".repeat(255),
	"a".repeat(2001),
	"-lead",
	"double--hyphen",
	"Gateweave",
	"G a t e w e a v e",
	"https://example.com",
	"https://example.com/#part",
	"urn:example:audience",
	"read:all",
	'has"quote',
	"has space",
	"zero\u200Bwidth",
	// zod counted text in code points: an emoji is one character, though it is two UTF-16 units.
	...[2, 40, 60, 100, 128, 200, 254, 2000].flatMap((limit) => [
		"\u{1F600}".repeat(limit - 1),
		"\u{1F600}".repeat(limit),
		"\u{1F600}".repeat(limit + 1),
		`a${"\u{1F600}".repeat(limit - 1)}`,
	]),
	"\u{1F600}",
	"\uD83D",
	"\uD83D".repeat(41),
	"\uDE00\uD83D".repeat(30),
	"line\nbreak",
	"person@example.com",
	"PERSON@Example.com",
	"  person@example.com  ",
	"@example.com",
	"@example",
	"person@example",
	".a@b.co",
	"owner",
	"admin",
	"member",
	"open",
	"closed",
	"client_secret_basic",
	0,
	1,
	-1,
	Number.NaN,
	Number.POSITIVE_INFINITY,
	true,
	false,
	[],
	[""],
	["x"],
	["https://example.com"],
	Array.from({ length: 6 }, (_, i) => `https://example.com/${i}`),
	Array.from({ length: 51 }, (_, i) => `id${i}`),
	[{}],
	{},
	{ name: "x" },
	{ a: 1 },
]);

type Path = (string | number)[];

function paths(value: unknown, at: Path = [], out: Path[] = []): Path[] {
	out.push(at);
	if (Array.isArray(value)) {
		for (const [i, item] of value.entries()) paths(item, [...at, i], out);
	} else if (value && typeof value === "object") {
		for (const [key, item] of Object.entries(value)) paths(item, [...at, key], out);
	}
	return out;
}

function parentOf(root: unknown, path: Path): unknown {
	let here = root as Record<string | number, unknown>;
	for (const key of path.slice(0, -1)) here = here[key] as Record<string | number, unknown>;
	return here;
}

/** One to three changes: drop a key, replace a value, add an unknown key, empty or repeat a list. */
function mutate(input: unknown, seed: number): unknown {
	const r = random(seed);
	let root = structuredClone(input);
	const count = 1 + Math.floor(r.next() * 3);
	for (let n = 0; n < count; n++) {
		const path = r.pick(paths(root));
		const how = r.next();
		if (path.length === 0) {
			if (how < 0.3 || !root || typeof root !== "object" || Array.isArray(root)) {
				root = structuredClone(r.pick(REPLACEMENTS));
			} else {
				(root as Record<string, unknown>)[r.pick(["extra", "nmae", "zzz"])] = 1;
			}
			continue;
		}
		const parent = parentOf(root, path);
		const key = path.at(-1) as string | number;
		if (!parent || typeof parent !== "object") continue;
		const target = (parent as Record<string | number, unknown>)[key];
		if (how < 0.2 && !Array.isArray(parent)) {
			Reflect.deleteProperty(parent, key);
		} else if (how < 0.3 && target && typeof target === "object" && !Array.isArray(target)) {
			(target as Record<string, unknown>)[r.pick(["extra", "nmae"])] = r.pick(REPLACEMENTS);
		} else if (how < 0.4 && Array.isArray(target)) {
			if (r.next() < 0.5) target.length = 0;
			else if (target.length > 0) target.push(structuredClone(target[0]));
		} else {
			(parent as Record<string | number, unknown>)[key] = structuredClone(r.pick(REPLACEMENTS));
		}
	}
	return root;
}

/** PARITY_CASES=40000 runs a longer round by hand; CI runs the default. */
const CASES = Number(process.env.PARITY_CASES ?? 2000);

function cases(base: unknown, offset: number): unknown[] {
	const out: unknown[] = [base, ...REPLACEMENTS];
	for (let i = 1; i < CASES; i++) out.push(mutate(base, offset + i));
	return out;
}

function compare(label: string, zod: unknown, valibot: v.GenericSchema, inputs: unknown[]) {
	const differences: string[] = [];
	let different = 0;
	let failed = 0;
	for (const [i, input] of inputs.entries()) {
		const a = byZod(zod as Parser, input);
		const b = byValibot(valibot, input);
		if (!a.ok) failed++;
		if (JSON.stringify(a) === JSON.stringify(b)) continue;
		different++;
		if (differences.length < 12) {
			differences.push(
				`${label} #${i}\n  input:   ${JSON.stringify(input)?.slice(0, 300)}\n  zod:     ${JSON.stringify(a).slice(0, 600)}\n  valibot: ${JSON.stringify(b).slice(0, 600)}`,
			);
		}
	}
	return { label, differences, different, failed, total: inputs.length };
}

const id = pipe(string(), minLength(1), maxLength(100));
const address = email("Enter an email address.", 254);

/** The bodies of server/auth, built as the server builds them. */
const valibotBodies: Record<keyof typeof zodBodies, v.GenericSchema> = {
	createWorkspace: strictObject({ name: workspaceName, slug: workspaceSlug }),
	renameWorkspace: strictObject({
		organizationId: id,
		data: strictObject({ name: workspaceName }),
	}),
	invite: strictObject({ organizationId: id, email: address, role: picklist(INVITED_ROLES) }),
	changeRole: strictObject({ organizationId: id, memberId: id, role: picklist(WORKSPACE_ROLES) }),
	createGroup: strictObject({ organizationId: id, name: groupName }),
	appGroups: strictObject({
		organizationId: id,
		clientId: id,
		groups: pipe(array(id), maxLength(50)),
		was: pipe(array(id), maxLength(50)),
	}),
	createApp: strictObject({
		organizationId: id,
		name: appName,
		redirectUris: pipe(
			array(pipe(string(), maxLength(2000, "That redirect URI is too long."))),
			minLength(1, "Enter where the app sends people back to."),
			maxLength(5, "An app can have at most 5 redirect URIs."),
		),
		clientAuth: v.optional(picklist(CLIENT_AUTH_METHODS)),
		requirePkce: v.optional(boolean()),
	}),
	createMachineClient: strictObject({
		organizationId: id,
		name: appName,
		ownerId: id,
		audiences: pipe(
			array(
				pipe(
					string(),
					minLength(1, "Enter an audience."),
					maxLength(2000, "That audience is too long."),
					check(
						(value: string) => value === value.trim(),
						"An audience cannot start or end with a space.",
					),
					check((value: string) => {
						try {
							const url = new URL(value);
							return Boolean(url.protocol) && !url.hash;
						} catch {
							return false;
						}
					}, "An audience has to be an absolute URI without a fragment."),
				),
			),
			minLength(1, "Enter at least one audience."),
			maxLength(10, "A machine client can have at most 10 audiences."),
		),
		scopes: pipe(
			array(
				pipe(
					string(),
					minLength(1, "Enter a scope."),
					maxLength(100, "That scope is too long."),
					check(
						(value: string) => !/[\s"\\]/.test(value),
						"A scope cannot hold space, a quote or a backslash.",
					),
				),
			),
			minLength(1, "Enter at least one scope."),
			maxLength(20, "A machine client can have at most 20 scopes."),
		),
		jwks: unknown(),
	}),
	allow: strictObject({ entry: allowEntry, note: allowNote }),
	signUp: strictObject({ signUp: picklist(["closed", "open"]) }),
	search: strictObject({ search: v.optional(pipe(string(), v.trim(), maxLength(254))) }),
	addOwner: strictObject({
		email: address,
		password: v.optional(pipe(string(), maxLength(128, "That password is not right."))),
	}),
	setUp: strictObject({
		email: address,
		name: pipe(
			string(),
			v.trim(),
			minLength(1, "Enter a name."),
			maxLength(100, "Enter a name of at most 100 characters."),
		),
		newPassword: string(),
	}),
	workspaceTwoFactor: strictObject({ organizationId: id, required: boolean() }),
	query: object({ slug: string() }),
	confirm: object({ response: record(v.string(), v.any()) }),
};

const SAMPLES: Record<keyof typeof zodBodies, unknown> = {
	createWorkspace: { name: "Tea Room", slug: "tea-room" },
	renameWorkspace: { organizationId: "org1", data: { name: "Tea Room" } },
	invite: { organizationId: "org1", email: "person@example.com", role: "member" },
	changeRole: { organizationId: "org1", memberId: "m1", role: "admin" },
	createGroup: { organizationId: "org1", name: "Kitchen" },
	appGroups: { organizationId: "org1", clientId: "c1", groups: ["g1", "g2"], was: [] },
	createApp: {
		organizationId: "org1",
		name: "Tea app",
		redirectUris: ["https://example.com/back"],
		clientAuth: "client_secret_basic",
		requirePkce: true,
	},
	createMachineClient: {
		organizationId: "org1",
		name: "Robot",
		ownerId: "m1",
		audiences: ["https://api.example.com"],
		scopes: ["read:all", "write"],
		jwks: { keys: [] },
	},
	allow: { entry: "@example.com", note: "Our team" },
	signUp: { signUp: "open" },
	search: { search: " tea " },
	addOwner: { email: "person@example.com", password: "secret" },
	setUp: { email: "person@example.com", name: " Ada ", newPassword: "long enough" },
	workspaceTwoFactor: { organizationId: "org1", required: true },
	query: { slug: "tea-room" },
	confirm: { response: { id: "x", type: "public-key" } },
};

const FIELD_SAMPLES = [
	"Tea Room",
	"tea-room",
	"Kitchen",
	"person@example.com",
	"@example.com",
	"A note",
	"",
];

describe("zod and Valibot agree", { timeout: 120_000 }, () => {
	it("on the names, addresses and list entries pages check", () => {
		const fields: [string, unknown, v.GenericSchema][] = [
			["workspaceName", zodWorkspace.workspaceName, workspaceName],
			["appName", zodWorkspace.appName, appName],
			["groupName", zodWorkspace.groupName, groupName],
			["workspaceSlug", zodWorkspace.workspaceSlug, workspaceSlug],
			["allowEntry", zodAllow.allowEntry, allowEntry],
			["allowNote", zodAllow.allowNote, allowNote],
		];
		const results = fields.map(([label, zod, valibot], n) =>
			compare(
				label,
				zod,
				valibot,
				FIELD_SAMPLES.flatMap((sample, k) => cases(sample, 1e6 * (n + 1) + 1e4 * k).slice(0, 300)),
			),
		);
		expect(results.flatMap((r) => r.differences)).toEqual([]);
		expect(results.reduce((sum, r) => sum + r.different, 0)).toBe(0);
	});

	it("on every shape of request body", () => {
		const results = Object.keys(zodBodies).map((name, n) => {
			const key = name as keyof typeof zodBodies;
			return compare(key, zodBodies[key], valibotBodies[key], cases(SAMPLES[key], 1e8 * (n + 1)));
		});
		for (const result of results) expect(result.failed, result.label).toBeGreaterThan(0);
		expect(results.flatMap((r) => r.differences)).toEqual([]);
		expect(results.reduce((sum, r) => sum + r.different, 0)).toBe(0);
	});
});
