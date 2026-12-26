import { describe, expect, it } from "vitest";
import { serverFnText } from "./schema";
import { clientId as zodClientId } from "./zod-reference/server-functions";

/**
 * TanStack Start throws a server function's refused input to the caller as its validator's issues,
 * as `JSON.stringify(issues, undefined, 2)` (createServerFn.js, execValidator). So the move from
 * zod must leave that text as it was, character for character: Valibot's own issues would send
 * back the caller's whole input, and words zod never used.
 */

type Standard = {
	"~standard": {
		validate(value: unknown): unknown;
	};
};

type Answer = { ok: true; value: unknown } | { ok: false; thrown: string };

async function asTanStack(validator: Standard, input: unknown): Promise<Answer> {
	const result = (await validator["~standard"].validate(input)) as {
		value?: unknown;
		issues?: readonly unknown[];
	};
	if (result.issues) return { ok: false, thrown: JSON.stringify(result.issues, undefined, 2) };
	return { ok: true, value: result.value };
}

const text = (count: number, unit = "a") => unit.repeat(count);

class Thing {
	readonly id = "made by a class";
}

const FIXED: Array<[string, unknown]> = [
	["empty", ""],
	["a client id", "client_7e1f0c"],
	["200 letters", text(200)],
	["201 letters", text(201)],
	["200 emoji", text(200, "\u{1F600}")],
	["201 emoji", text(201, "\u{1F600}")],
	["100 emoji, 200 UTF-16 units", text(100, "\u{1F600}")],
	["200 lone halves", text(200, "\uD83D")],
	["201 lone halves", text(201, "\uD83D")],
	["a long text", text(100_000)],
	["spaces around", "  client  "],
	["undefined", undefined],
	["null", null],
	["a number", 5],
	["zero", 0],
	["NaN", Number.NaN],
	["Infinity", Number.POSITIVE_INFINITY],
	["-Infinity", Number.NEGATIVE_INFINITY],
	["a bigint", 10n],
	["true", true],
	["an object", { clientId: "client_7e1f0c" }],
	["an empty object", {}],
	["an array", ["client_7e1f0c"]],
	["a date", new Date(0)],
	["a class instance", new Thing()],
	["a null prototype", Object.create(null)],
	["a symbol", Symbol("client")],
	["a function", () => "client"],
];

/** A small seeded generator, so a failing case can be found again by its number. */
function random(seed: number) {
	// mulberry32, which spreads small seeds from the first number on.
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let mixed = Math.imul(state ^ (state >>> 15), state | 1);
		mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
	};
}

const PIECES = ["a", "Z", "0", "_", "-", " ", "\u{1F600}", "\u00E9", "\uD83D", "\u200D", "\n"];

/** Texts around the limit, made of pieces that count as one or two UTF-16 units. */
function seeded(count: number): Array<[string, unknown]> {
	return Array.from({ length: count }, (_, index) => {
		const next = random(index + 1);
		const length = 190 + Math.floor(next() * 21);
		let value = "";
		for (let at = 0; at < length; at++) value += PIECES[Math.floor(next() * PIECES.length)];
		return [`seeded ${index + 1}`, value];
	});
}

describe("the client id of oauth-app.ts's server functions answers as zod did", () => {
	const validator = serverFnText(200);

	it.each(FIXED)("%s", async (_label, input) => {
		expect(await asTanStack(validator, input)).toStrictEqual(await asTanStack(zodClientId, input));
	});

	it("agrees on 2,000 seeded texts around the limit", async () => {
		const cases = seeded(2_000);
		let refused = 0;
		for (const [label, input] of cases) {
			const zod = await asTanStack(zodClientId, input);
			if (!zod.ok) refused++;
			expect(await asTanStack(validator, input), label).toStrictEqual(zod);
		}
		// Both sides of the limit are there.
		expect(refused).toBeGreaterThan(200);
		expect(refused).toBeLessThan(1_800);
	});

	it("never sends the caller's input back", async () => {
		const secret = `${text(201)}secret-marker`;
		const answer = await asTanStack(validator, secret);
		expect(answer.ok).toBe(false);
		expect(JSON.stringify(answer)).not.toContain("secret-marker");
	});
});
