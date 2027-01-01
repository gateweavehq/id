import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, schema } from "./db";
import { faulty, migratedD1 } from "./db/faulty-d1";
import { pruneLogoutOutbox } from "./db/prune";
import {
	CODE_MAIL,
	countPageReport,
	INVITATION_MAIL,
	jobHealth,
	jobHealthResponse,
	recordRun,
	recordTurnstile,
	TURNSTILE,
	TURNSTILE_PAGE,
} from "./jobs";
import { consumeLogouts } from "./logout-consumer";
import { OUTBOX_CRON, runCron } from "./logout-outbox";

let real: D1Database;
let dispose: () => Promise<void>;

beforeAll(async () => {
	({ d1: real, dispose } = await migratedD1("jobs-test"));
});

afterAll(async () => {
	await dispose?.();
});

const DAY = 86_400_000;
const logout = { clientId: "track", sub: "pairwise-person", sid: "ended-session" };
const queue = { send: async () => {} };

beforeEach(async () => {
	const db = createDb(real);
	await db.delete(schema.logoutOutbox).run();
	await db.delete(schema.logoutDead).run();
	await db.delete(schema.jobRun).run();
	vi.spyOn(console, "warn").mockImplementation(() => {});
});

async function state(name: string, now?: number) {
	const { jobs } = await jobHealth(createDb(real), new Set(), now);
	return jobs.find((job) => job.name === name)?.state;
}

async function lost() {
	const rows = await createDb(real).select().from(schema.jobRun);
	return rows.find((row) => row.name === "logout-delivery")?.count ?? 0;
}

function message(id: string, attempts: number, body: unknown = logout) {
	return { id, attempts, body, timestamp: new Date(), ack: vi.fn(), retry: vi.fn() };
}

function batch(queueName: string, messages: ReturnType<typeof message>[]) {
	return { queue: queueName, messages } as unknown as MessageBatch<unknown>;
}

const retryDelay = (attempt: number) => attempt * 60;

describe("the logout consumer", () => {
	it("puts a message that throws back with a pause, and goes on with the rest", async () => {
		const first = message("one", 1);
		const second = message("two", 1);
		const deliver = vi
			.fn()
			.mockRejectedValueOnce(new Error("D1 is away"))
			.mockResolvedValue("done");
		await consumeLogouts(createDb(real), batch("logouts", [first, second]), {
			deliver,
			retryDelay,
		});
		expect(first.retry).toHaveBeenCalledWith({ delaySeconds: 120 });
		expect(first.ack).not.toHaveBeenCalled();
		expect(second.ack).toHaveBeenCalled();
	});

	it("counts a logout given up after 12 tries, and shows it for a day", async () => {
		const last = message("one", 12);
		await consumeLogouts(createDb(real), batch("logouts", [last]), {
			deliver: async () => "again",
			retryDelay,
		});
		expect(last.ack).toHaveBeenCalled();
		expect(await lost()).toBe(1);
		expect(await state("logout-delivery")).toBe("failed");
		expect(await state("logout-delivery", Date.now() + DAY + 60_000)).toBe("ok");
	});

	it("counts a logout whose last try threw, instead of trying past the queue's retention", async () => {
		const last = message("one", 12);
		await consumeLogouts(createDb(real), batch("logouts", [last]), {
			deliver: async () => {
				throw new Error("D1 is away");
			},
			retryDelay,
		});
		expect(last.retry).not.toHaveBeenCalled();
		expect(last.ack).toHaveBeenCalled();
		expect(await lost()).toBe(1);
	});

	it("keeps a given-up logout it cannot count, and ends within the queue's retention", async () => {
		const { database, state: fault } = faulty(real);
		fault.only = /^insert into "job_run"/i;
		fault.failures = 99;
		const longest = 6 * 3600;
		// The pause before the first try, then the one after each of the other deliveries.
		let seconds = longest;
		for (let attempts = 1; attempts <= 20; attempts++) {
			const each = message("one", attempts);
			await consumeLogouts(createDb(database), batch("logouts", [each]), {
				deliver: async () => {
					throw new Error("D1 is away");
				},
				retryDelay: () => longest,
			});
			expect(each.ack).not.toHaveBeenCalled();
			seconds += each.retry.mock.calls[0]?.[0].delaySeconds;
		}
		expect(seconds).toBeLessThan(4 * 24 * 3600);
	});

	it("keeps and counts a dead-lettered logout once, without sending it", async () => {
		const deliver = vi.fn();
		const earlier = new Date(Date.now() - 3_600_000);
		for (const each of [message("one", 1), message("one", 2)]) {
			await consumeLogouts(createDb(real), batch("logouts-dead", [each]), { deliver, retryDelay });
			expect(each.ack).toHaveBeenCalled();
			expect(await lost()).toBe(1);
			if (each.attempts === 1) {
				await createDb(real).update(schema.jobRun).set({ failedAt: earlier }).run();
			}
		}
		const [run] = await createDb(real).select().from(schema.jobRun);
		expect(run?.failedAt).toEqual(earlier);
		expect(deliver).not.toHaveBeenCalled();
		expect(await createDb(real).select().from(schema.logoutDead)).toMatchObject([logout]);
		expect(await state("logout-delivery")).toBe("failed");
	});
});

describe("logouts deleted unsent", () => {
	it("counts an outbox row deleted past its retention", async () => {
		await createDb(real)
			.insert(schema.logoutOutbox)
			.values({ id: "old", ...logout, createdAt: new Date(Date.now() - DAY - 60_000) })
			.run();
		await runCron(createDb(real), OUTBOX_CRON, queue);
		expect(await lost()).toBe(1);
		expect(await state("logout-delivery")).toBe("failed");
	});
});

describe("a clean-up that fails", () => {
	const old = () => new Date(Date.now() - DAY - 60_000);

	async function owe(count: number) {
		await real
			.prepare(
				"WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) INSERT INTO logout_outbox (id, client_id, sub, sid, created_at) SELECT 'owed-' || i, 'track', 'pairwise-person', 'ended-session', ? FROM n",
			)
			.bind(count, old().getTime())
			.run();
	}

	const left = () => createDb(real).$count(schema.logoutOutbox);

	it("deletes no owed logout it could not count", async () => {
		await owe(1);
		const { database, state: fault } = faulty(real);
		fault.only = /^insert into "job_run"/i;
		fault.failures = 1;
		await expect(pruneLogoutOutbox(createDb(database))).rejects.toThrow();
		expect(await left()).toBe(1);
		await pruneLogoutOutbox(createDb(real));
		expect(await left()).toBe(0);
		expect(await lost()).toBe(1);
	});

	it("keeps the count of the batches before the one that failed", async () => {
		await owe(1001);
		// Refuses the second batch: the first leaves one row.
		await real
			.prepare(
				"CREATE TRIGGER refuse_last BEFORE DELETE ON logout_outbox WHEN (SELECT count(*) FROM logout_outbox) = 1 BEGIN SELECT RAISE(ABORT, 'refused'); END",
			)
			.run();
		try {
			await expect(pruneLogoutOutbox(createDb(real))).rejects.toThrow();
		} finally {
			await real.prepare("DROP TRIGGER refuse_last").run();
		}
		expect(await left()).toBe(1);
		expect(await lost()).toBe(1000);
	});

	it("still deletes old dead-lettered logouts when the outbox fails, then reports it", async () => {
		await createDb(real)
			.insert(schema.logoutDead)
			.values({ id: "dead", ...logout, createdAt: old() })
			.run();
		const { database, state: fault } = faulty(real);
		fault.only = /^delete from "logout_outbox"/i;
		fault.failures = 1;
		await expect(pruneLogoutOutbox(createDb(database))).rejects.toThrow();
		expect(await createDb(real).$count(schema.logoutDead)).toBe(0);
	});
});

describe("the cron's steps", () => {
	it("are ok after a run and late after twice their interval and 15 minutes", async () => {
		await runCron(createDb(real), OUTBOX_CRON, queue);
		await runCron(createDb(real), "17 3 * * *", queue);
		expect((await jobHealth(createDb(real))).ok).toBe(true);
		expect(await state("logout-cleanup", Date.now() + 24 * 60_000)).toBe("ok");
		expect(await state("logout-cleanup", Date.now() + 26 * 60_000)).toBe("late");
		expect(await state("daily-cleanup", Date.now() + 2 * DAY)).toBe("ok");
		expect(await state("daily-cleanup", Date.now() + 2 * DAY + 16 * 60_000)).toBe("late");
	});

	it("shows the step that failed", async () => {
		const { database, state: fault } = faulty(real);
		fault.only = /^delete from "session"/i;
		fault.failures = 1;
		await expect(runCron(createDb(database), "17 3 * * *", queue)).rejects.toThrow();
		expect(await state("daily-cleanup")).toBe("failed");
		expect(await state("logout-handoff")).toBe("ok");
	});

	it("shows a handoff the queue refused", async () => {
		await createDb(real)
			.insert(schema.logoutOutbox)
			.values({ id: "owed", ...logout, createdAt: new Date(Date.now() - 3_600_000) })
			.run();
		await runCron(createDb(real), OUTBOX_CRON, {
			send: async () => {
				throw new Error("queue unavailable");
			},
		});
		expect(await state("logout-handoff")).toBe("failed");
	});
});

describe("code mail", () => {
	it("stays failed for an hour after a failure, whatever goes out next", async () => {
		await recordRun(createDb(real), CODE_MAIL, false);
		expect(await state(CODE_MAIL)).toBe("failed");
		await recordRun(createDb(real), CODE_MAIL, true);
		expect(await state(CODE_MAIL)).toBe("failed");
		expect(await state(CODE_MAIL, Date.now() + 61 * 60_000)).toBe("ok");
		const [row] = await createDb(real).select().from(schema.jobRun);
		expect(row?.failedAt).toBeInstanceOf(Date);
		expect(row?.succeededAt).toBeInstanceOf(Date);
	});
});

describe("what one run leaves behind", () => {
	it("lists Turnstile only once it has failed, and lets old failures age out", async () => {
		const db = createDb(real);
		await recordTurnstile(db, true);
		expect((await jobHealth(db)).jobs).toEqual([]);
		await recordTurnstile(db, false);
		await recordRun(db, INVITATION_MAIL, false);
		expect(await state(TURNSTILE)).toBe("failed");
		for (const name of [TURNSTILE, INVITATION_MAIL]) {
			expect(await state(name, Date.now() + DAY + 60_000)).toBe("ok");
		}
		await recordTurnstile(db, true);
		expect(await state(TURNSTILE)).toBe("ok");
	});

	it("lets an old code-mail failure age out, until the next send fails", async () => {
		await recordRun(createDb(real), CODE_MAIL, false);
		expect(await state(CODE_MAIL, Date.now() + DAY - 60_000)).toBe("failed");
		expect(await state(CODE_MAIL, Date.now() + DAY + 60_000)).toBe("ok");
		await recordRun(createDb(real), CODE_MAIL, false);
		expect(await state(CODE_MAIL)).toBe("failed");
	});

	it("tries once more to write a failed run", async () => {
		await recordRun(createDb(real), "daily-cleanup", true);
		const { database, state: fault } = faulty(real);
		fault.only = /^insert into "job_run"/i;
		fault.failures = 1;
		await recordRun(createDb(database), "daily-cleanup", false);
		expect(await state("daily-cleanup")).toBe("failed");
	});
});

describe("pages that could not run the check", () => {
	const HOUR = 3_600_000;

	it("turn the job red once five are counted within an hour, and not for a few", async () => {
		const db = createDb(real);
		const start = Date.now();
		for (let report = 0; report < 4; report++) await countPageReport(db, start + report);
		expect(await state(TURNSTILE_PAGE, start + 10)).toBe("ok");
		await countPageReport(db, start + 5);
		expect(await state(TURNSTILE_PAGE, start + 10)).toBe("failed");
		expect(await state(TURNSTILE_PAGE, start + HOUR + 10)).toBe("ok");
	});

	it("are not added up across hours", async () => {
		const db = createDb(real);
		const start = Date.now();
		for (let report = 0; report < 8; report++) {
			await countPageReport(db, start + report * 0.5 * HOUR);
		}
		expect(await state(TURNSTILE_PAGE, start + 3.5 * HOUR)).toBe("ok");
	});
});

describe("GET /health/jobs", () => {
	const ask = (d1: D1Database, method = "GET") =>
		jobHealthResponse(new Request("https://id.test/health/jobs", { method }), createDb(d1));

	it("answers names, ages and states, with 503 once one is not ok", async () => {
		await recordRun(createDb(real), CODE_MAIL, true);
		const well = await ask(real);
		expect(well.status).toBe(200);
		expect(well.headers.get("cache-control")).toBe("public, max-age=60");
		expect(await well.json()).toEqual({
			ok: true,
			jobs: [{ name: CODE_MAIL, ageMinutes: 0, state: "ok" }],
		});
		await recordRun(createDb(real), CODE_MAIL, false);
		expect((await ask(real)).status).toBe(503);
	});

	it("answers an empty list when the database cannot be read", async () => {
		const { database, state: fault } = faulty(real);
		fault.failures = 99;
		const answer = await ask(database);
		expect(answer.status).toBe(503);
		expect(await answer.json()).toEqual({ ok: false, jobs: [] });
	});

	it("is read only", async () => {
		expect((await ask(real, "POST")).status).toBe(405);
	});
});
