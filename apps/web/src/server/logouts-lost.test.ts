import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, schema } from "./db";
import { faulty, migratedD1 } from "./db/faulty-d1";
import { queueLogout } from "./logouts";

const held = vi.hoisted(() => ({
	env: {} as { LOGOUTS?: { send: () => Promise<void> } },
	db: undefined as unknown,
}));

vi.mock("cloudflare:workers", () => ({ env: held.env }));
vi.mock("./auth", () => ({
	get db() {
		return held.db;
	},
	getAuth: vi.fn(),
}));

let real: D1Database;
let dispose: () => Promise<void>;

beforeAll(async () => {
	({ d1: real, dispose } = await migratedD1("logouts-lost-test"));
});

afterAll(async () => {
	await dispose?.();
});

beforeEach(async () => {
	held.db = createDb(real);
	delete held.env.LOGOUTS;
	await createDb(real).delete(schema.jobRun).run();
	vi.spyOn(console, "warn").mockImplementation(() => {});
});

const logout = { clientId: "track", sub: "pairwise-person", sid: "ended-session" };

async function lost() {
	const rows = await createDb(real).select().from(schema.jobRun);
	return rows.find((row) => row.name === "logout-delivery")?.count ?? 0;
}

describe("a missed logout that cannot be handed on", () => {
	it("is counted when there is no queue", async () => {
		await queueLogout(logout);
		expect(await lost()).toBe(1);
	});

	it("is counted when neither the outbox nor the queue takes it", async () => {
		const { database, state } = faulty(real);
		state.only = /^insert into "logout_outbox"/i;
		state.failures = 1;
		held.db = createDb(database);
		held.env.LOGOUTS = {
			send: async () => {
				throw new Error("queue unavailable");
			},
		};
		await queueLogout(logout);
		expect(await lost()).toBe(1);
	});
});
