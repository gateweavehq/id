import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startId, TURNSTILE_TOKENS, WRONG_TURNSTILE_SECRET } from "./id-worker";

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

describe("Turnstile in the job health", () => {
	let clients = 0;
	// Each from an address of its own, so that the rate limit stays out of the way.
	const signIn = (worker: typeof id, token: string, end = "") =>
		worker.fetch(`${origin}/api/auth/sign-in/email${end}`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin,
				"cf-connecting-ip": `198.51.100.${++clients}`,
				"x-captcha-response": token,
			},
			body: JSON.stringify({ email: "nobody@example.com", password: "a-long-password" }),
		});
	const state = async (worker: typeof id) => {
		const answer = await (await worker.fetch(`${origin}/health/jobs`)).text();
		const { jobs } = JSON.parse(answer) as { jobs: { name: string; state: string }[] };
		return { answer, state: jobs.find((job) => job.name === "turnstile")?.state };
	};

	it("is failed by a wrong secret, and says neither the secret nor its codes", async () => {
		const wrong = await startId(origin, {
			turnstile: true,
			turnstileSecret: WRONG_TURNSTILE_SECRET,
		});
		try {
			const refused = await signIn(wrong, TURNSTILE_TOKENS.good);
			expect(refused.status).toBe(503);
			const said = await refused.text();
			expect(said).toContain("not working right now");
			await expect.poll(async () => (await state(wrong)).state).toBe("failed");
			// The plugin also guards the address with a slash at its end.
			expect((await signIn(wrong, TURNSTILE_TOKENS.good, "/")).status).toBe(503);
			for (const text of [said, (await state(wrong)).answer]) {
				expect(text).not.toContain(WRONG_TURNSTILE_SECRET);
				expect(text).not.toContain("input-secret");
			}
		} finally {
			await wrong.dispose();
		}
	});

	it("is failed while Siteverify is down, and not by a token that is refused or too long", async () => {
		const guarded = await startId(origin, { turnstile: true });
		try {
			expect((await signIn(guarded, TURNSTILE_TOKENS.refused)).status).toBe(403);
			expect((await signIn(guarded, TURNSTILE_TOKENS.good)).status).toBe(401);
			await signIn(guarded, "x".repeat(2049));
			await new Promise((resolve) => setTimeout(resolve, 200));
			expect((await state(guarded)).state).toBeUndefined();

			expect((await signIn(guarded, TURNSTILE_TOKENS.unavailable)).status).toBe(503);
			await expect.poll(async () => (await state(guarded)).state).toBe("failed");
			// A path without the check says nothing about it.
			await guarded.fetch(`${origin}/api/auth/get-session`, {
				headers: { origin, "x-captcha-response": "any" },
			});
			expect((await state(guarded)).state).toBe("failed");

			expect((await signIn(guarded, TURNSTILE_TOKENS.refused)).status).toBe(403);
			await expect.poll(async () => (await state(guarded)).state).toBe("ok");
		} finally {
			await guarded.dispose();
		}
	});
});

async function jobState(worker: typeof id, name: string) {
	const answer = await (await worker.fetch(`${origin}/health/jobs`)).json();
	const { jobs } = answer as { jobs: { name: string; state: string }[] };
	return jobs.find((job) => job.name === name)?.state;
}

describe("GitHub sign-in in the job health", () => {
	it("is failed when GitHub cannot be asked about the person, and not by their own no", async () => {
		const worker = await startId(origin, { github: true });
		try {
			const comeBack = async (query: Record<string, string>) => {
				const started = await worker.fetch(`${origin}/api/auth/sign-in/social`, {
					method: "POST",
					headers: { "content-type": "application/json", origin },
					body: JSON.stringify({ provider: "github", callbackURL: "/account" }),
				});
				const { url } = (await started.json()) as { url: string };
				const cookie = started.headers
					.getSetCookie()
					.map((each) => each.split(";")[0])
					.join("; ");
				const state = new URL(url).searchParams.get("state") ?? "";
				await worker.fetch(
					`${origin}/api/auth/callback/github?${new URLSearchParams({ ...query, state })}`,
					{ headers: { cookie }, redirect: "manual" },
				);
			};
			await comeBack({ error: "access_denied" });
			await new Promise((resolve) => setTimeout(resolve, 200));
			expect(await jobState(worker, "github-sign-in")).toBeUndefined();

			await comeBack({ error: "redirect_uri_mismatch" });
			await expect.poll(() => jobState(worker, "github-sign-in")).toBe("failed");
		} finally {
			await worker.dispose();
		}
	});
});

describe("a page that could not run the check", () => {
	it("is counted once a network, from our own pages alone", async () => {
		const worker = await startId(origin, { turnstile: true });
		try {
			const report = (address: string, from = origin) =>
				worker.fetch(`${origin}/health/client`, {
					method: "POST",
					headers: { origin: from, "cf-connecting-ip": address },
				});
			expect((await report("192.0.2.1", "https://elsewhere.test")).status).toBe(403);
			for (let again = 0; again < 6; again++) {
				expect((await report("192.0.2.1")).status).toBe(204);
			}
			expect(await jobState(worker, "turnstile-page")).toBe("ok");
			for (const host of [2, 3, 4, 5]) await report(`192.0.2.${host}`);
			expect(await jobState(worker, "turnstile-page")).toBe("failed");
		} finally {
			await worker.dispose();
		}
	});
});

describe("a sender that cannot be read", () => {
	it("shows both mail jobs as failed", async () => {
		const broken = await startId(origin, { settings: { EMAIL_FROM: "not an address" } });
		try {
			const answer = await broken.fetch(`${origin}/health/jobs`);
			expect(answer.status).toBe(503);
			const { jobs } = (await answer.json()) as { jobs: object[] };
			for (const name of ["code-mail", "invitation-mail"]) {
				expect(jobs).toContainEqual({ name, ageMinutes: 0, state: "failed" });
			}
		} finally {
			await broken.dispose();
		}
	});
});
