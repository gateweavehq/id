import { describe, expect, it } from "vitest";
import { requireFreshSession } from "./workspace-access";

// The freshness gate's reading of the freshness age. Nothing in this deployment sets it, but a
// zero means freshness turned off in Better Auth's own middleware and in the passkey gates —
// never "no session is ever fresh" — and this gate reads it the same way.

function ctx(freshAge: number) {
	return { context: { sessionConfig: { freshAge } } } as never;
}

function session(ageMs: number) {
	return { session: { createdAt: new Date(Date.now() - ageMs) } } as never;
}

describe("requireFreshSession", () => {
	it("passes a fresh session and refuses a stale one", () => {
		expect(() => requireFreshSession(session(1000), ctx(300))).not.toThrow();
		try {
			requireFreshSession(session(600_000), ctx(300));
			expect.unreachable("a stale session must be refused");
		} catch (error) {
			expect((error as { body?: { code?: string } }).body?.code).toBe("SESSION_NOT_FRESH");
		}
	});

	it("reads a zero freshness age as freshness turned off, as the middleware does", () => {
		// However old the session is, a zero age is no gate at all — matching
		// `freshSessionMiddleware` and the passkey gates, never the inverted reading.
		expect(() => requireFreshSession(session(86_400_000), ctx(0))).not.toThrow();
	});
});
