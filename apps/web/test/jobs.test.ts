import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startId } from "./id-worker";

const origin = "https://id.test";

let id: Awaited<ReturnType<typeof startId>>;

beforeAll(async () => {
	id = await startId(origin);
});

afterAll(async () => {
	await id?.dispose();
});

describe("the built Worker's job health", () => {
	it("answers without a session, with the cron jobs counted from the migration", async () => {
		const answer = await id.fetch(`${origin}/health/jobs`);
		expect(answer.status).toBe(200);
		expect(answer.headers.get("set-cookie")).toBeNull();
		expect(answer.headers.get("cache-control")).toBe("public, max-age=60");
		expect(await answer.json()).toEqual({
			ok: true,
			jobs: ["daily-cleanup", "logout-cleanup", "logout-handoff"].map((name) => ({
				name,
				ageMinutes: 0,
				state: "ok",
			})),
		});
	});

	it("keeps an owed logout it cannot count, and still clears the dead-lettered ones", async () => {
		const old = Date.now() - 25 * 3_600_000;
		const insert = (table: string) =>
			id.db
				.prepare(
					`INSERT INTO ${table} (id, client_id, sub, sid, created_at) VALUES ('old', 'track', 'pairwise-person', 'ended-session', ?)`,
				)
				.bind(old);
		const left = async (table: string) =>
			(await id.db.prepare(`SELECT id FROM ${table}`).all()).results.length;
		await id.db.batch([insert("logout_outbox"), insert("logout_dead")]);
		await id.db
			.prepare(
				"CREATE TRIGGER refuse_count BEFORE INSERT ON job_run WHEN NEW.name = 'logout-delivery' BEGIN SELECT RAISE(ABORT, 'refused'); END",
			)
			.run();
		try {
			await id.runCron("*/5 * * * *").catch(() => {});
		} finally {
			await id.db.prepare("DROP TRIGGER refuse_count").run();
		}
		expect(await left("logout_outbox")).toBe(1);
		expect(await left("logout_dead")).toBe(0);

		await id.runCron("*/5 * * * *");
		expect(await left("logout_outbox")).toBe(0);
		const lost = id.db.prepare("SELECT count FROM job_run WHERE name = 'logout-delivery'");
		expect(await lost.first("count")).toBe(1);
		await id.db.prepare("DELETE FROM job_run WHERE name = 'logout-delivery'").run();
	});

	it("keeps that a sign-up code was accepted, and no address", async () => {
		const sent = await id.fetch(`${origin}/api/auth/email-otp/send-verification-otp`, {
			method: "POST",
			headers: { "content-type": "application/json", origin },
			body: JSON.stringify({ email: "new@example.com", type: "sign-in" }),
		});
		expect(sent.status).toBe(200);
		await expect
			.poll(async () => {
				const answer = await id.fetch(`${origin}/health/jobs`);
				const { jobs } = (await answer.json()) as { jobs: { name: string; state: string }[] };
				return jobs.find((job) => job.name === "code-mail")?.state;
			})
			.toBe("ok");
		const { results } = await id.db.prepare("SELECT * FROM job_run").all();
		expect(JSON.stringify(results)).not.toContain("example.com");
	});

	it("is not failed by an address the email service refuses by itself", async () => {
		await id.fetch(`${origin}/api/auth/email-otp/send-verification-otp`, {
			method: "POST",
			headers: { "content-type": "application/json", origin },
			body: JSON.stringify({ email: "bounced@example.com", type: "sign-in" }),
		});
		await new Promise((resolve) => setTimeout(resolve, 500));
		expect((await id.fetch(`${origin}/health/jobs`)).status).toBe(200);
	});

	it("is failed while the last code mail was refused", async () => {
		await id.fetch(`${origin}/api/auth/email-otp/send-verification-otp`, {
			method: "POST",
			headers: { "content-type": "application/json", origin },
			body: JSON.stringify({ email: "refused@example.com", type: "sign-in" }),
		});
		await expect.poll(async () => (await id.fetch(`${origin}/health/jobs`)).status).toBe(503);
		expect(await (await id.fetch(`${origin}/health/jobs`)).json()).toMatchObject({
			ok: false,
			jobs: expect.arrayContaining([
				expect.objectContaining({ name: "code-mail", state: "failed" }),
			]),
		});
	});
});

describe("a sender that cannot be read", () => {
	it("shows the code mail as failed", async () => {
		const broken = await startId(origin, { settings: { EMAIL_FROM: "not an address" } });
		try {
			const answer = await broken.fetch(`${origin}/health/jobs`);
			expect(answer.status).toBe(503);
			const { jobs } = (await answer.json()) as { jobs: object[] };
			expect(jobs).toContainEqual({ name: "code-mail", ageMinutes: 0, state: "failed" });
		} finally {
			await broken.dispose();
		}
	});
});
