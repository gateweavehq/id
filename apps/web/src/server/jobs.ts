import { and, eq, type SQL, sql } from "drizzle-orm";
import { type Database, schema } from "./db";

// "Job health" in docs/architecture.md.

/** The cron's steps, and how often each is due. One is late after twice that and 15 minutes. */
const EVERY_MINUTES = {
	"logout-cleanup": 5,
	"logout-handoff": 5,
	"daily-cleanup": 24 * 60,
} as const;

export type CronStep = keyof typeof EVERY_MINUTES;
/** Logouts that will never reach their app. */
const LOST_LOGOUTS = "logout-delivery";
export const CODE_MAIL = "code-mail";
export const INVITATION_MAIL = "invitation-mail";
/** The check in front of password sign-in and the other guarded forms. */
export const TURNSTILE = "turnstile";
/** The same check as the page runs it: its script, which only the browser can say failed. */
export const TURNSTILE_PAGE = "turnstile-page";
export const GITHUB_SIGN_IN = "github-sign-in";

/** What runs only when someone asks, so that one old failure ages out. */
const ON_REQUEST = new Set<string>([CODE_MAIL, INVITATION_MAIL, TURNSTILE, GITHUB_SIGN_IN]);

/** A failed mail shows this long, whatever went out after it: the next one is someone else's. */
const MAIL_FAILURE_SHOWS_MS = 60 * 60_000;
/** Reports are counted within an hour, and this many turn the job red: a few are a few browsers. */
const REPORTS_WINDOW_MS = 60 * 60_000;
const REPORTS_NOTED = 5;

/** How long a lost logout shows. */
const LOSS_SHOWS_MS = 24 * 60 * 60_000;

/**
 * Keeps how a job's run went. Never throws: what ran has run, and must not fail or run again because
 * this could not be written. A cron step that is never written shows as late.
 */
export async function recordRun(
	db: Database,
	name:
		| CronStep
		| typeof CODE_MAIL
		| typeof INVITATION_MAIL
		| typeof TURNSTILE
		| typeof GITHUB_SIGN_IN,
	ok: boolean,
): Promise<void> {
	const at = new Date();
	const run = ok ? { ok, succeededAt: at } : { ok, failedAt: at };
	// A failure that stays unwritten reads as the last run's ok, so it gets a second try.
	for (let tries = ok ? 1 : 2; tries > 0; tries--) {
		try {
			await db
				.insert(schema.jobRun)
				.values({ name, ...run })
				.onConflictDoUpdate({ target: schema.jobRun.name, set: run })
				.run();
			return;
		} catch (error) {
			console.warn(`could not record a run of ${name}: ${errorName(error)}`);
		}
	}
}

/**
 * Keeps whether Turnstile could be asked. It is asked at every guarded form, so that it worked is
 * written only after a failure, and it is listed only once it has failed. Never throws either.
 */
export async function recordTurnstile(db: Database, works: boolean): Promise<void> {
	return recordAsked(db, TURNSTILE, works);
}

/** The same for GitHub sign-in, which every callback asks. */
export async function recordGitHubSignIn(db: Database, works: boolean): Promise<void> {
	return recordAsked(db, GITHUB_SIGN_IN, works);
}

async function recordAsked(
	db: Database,
	name: typeof TURNSTILE | typeof GITHUB_SIGN_IN,
	works: boolean,
): Promise<void> {
	if (!works) return recordRun(db, name, false);
	try {
		await db
			.update(schema.jobRun)
			.set({ ok: true, succeededAt: new Date() })
			.where(and(eq(schema.jobRun.name, name), eq(schema.jobRun.ok, false)))
			.run();
	} catch (error) {
		console.warn(`could not record a run of ${name}: ${errorName(error)}`);
	}
}

/**
 * Counts a page that could not run the check. `succeededAt` is where the hour being counted began:
 * no report is a success, and the table needs no column of its own for it. Never throws.
 */
export async function countPageReport(db: Database, now = Date.now()): Promise<void> {
	const { jobRun } = schema;
	const at = sql.param(new Date(now), jobRun.failedAt);
	const since = sql.param(new Date(now - REPORTS_WINDOW_MS), jobRun.succeededAt);
	try {
		await db
			.insert(jobRun)
			.values({
				name: TURNSTILE_PAGE,
				ok: false,
				succeededAt: new Date(now),
				failedAt: new Date(now),
				count: 1,
			})
			.onConflictDoUpdate({
				target: jobRun.name,
				set: {
					failedAt: new Date(now),
					count: sql`case when ${jobRun.succeededAt} > ${since} then ${jobRun.count} + 1 else 1 end`,
					succeededAt: sql`case when ${jobRun.succeededAt} > ${since} then ${jobRun.succeededAt} else ${at} end`,
				},
			})
			.run();
	} catch (error) {
		console.warn(`could not record a run of ${TURNSTILE_PAGE}: ${errorName(error)}`);
	}
}

/**
 * The statement that counts owed logouts as lost. `lost` may be an expression, which a batch uses to
 * count what its next statement changes. Nothing lost writes nothing, so the time of the last loss stays.
 */
export function countLostLogouts(db: Database, lost: number | SQL) {
	const failedAt = new Date();
	// The columns in the table's order: name, ok, succeeded_at, failed_at, count.
	const loss = sql`select ${LOST_LOGOUTS}, 0, null, ${sql.param(failedAt, schema.jobRun.failedAt)}, lost from (select ${lost} as lost) where lost > 0`;
	return db
		.insert(schema.jobRun)
		.select(loss)
		.onConflictDoUpdate({
			target: schema.jobRun.name,
			set: { failedAt, count: sql`${schema.jobRun.count} + excluded.count` },
		});
}

/**
 * Counts a logout an app refused. One app that refuses is that app's own fault, so this alone changes
 * no job. When another app answered the same way within a day, ID is the likely cause, and the logout
 * is counted as lost.
 */
export async function countRefusedLogout(
	db: Database,
	clientId: string,
	status: number,
): Promise<void> {
	const { logoutRefusal } = schema;
	const refusedAt = new Date();
	const since = new Date(refusedAt.getTime() - LOSS_SHOWS_MS);
	await db.batch([
		db
			.insert(logoutRefusal)
			.values({ clientId, status, count: 1, refusedAt })
			.onConflictDoUpdate({
				target: [logoutRefusal.clientId, logoutRefusal.status],
				set: { count: sql`${logoutRefusal.count} + 1`, refusedAt },
			}),
		countLostLogouts(
			db,
			sql`exists (select 1 from ${logoutRefusal} where ${logoutRefusal.status} = ${status} and ${logoutRefusal.clientId} <> ${clientId} and ${logoutRefusal.refusedAt} > ${sql.param(since, logoutRefusal.refusedAt)})`,
		),
	]);
}

export interface JobState {
	name: string;
	ageMinutes: number;
	state: "ok" | "late" | "failed";
}

/**
 * What `/health/jobs` answers: names, ages and states, and nothing else. `off` names the jobs this
 * deployment does not run, and `broken` those its settings keep from running. A job nothing has
 * happened to yet is not listed, unless it is broken.
 */
export async function jobHealth(
	db: Database,
	off: ReadonlySet<string> = new Set(),
	now = Date.now(),
	broken: ReadonlySet<string> = new Set(),
): Promise<{ ok: boolean; jobs: JobState[] }> {
	const rows = await db.select().from(schema.jobRun).orderBy(schema.jobRun.name);
	const jobs = rows
		.filter((row) => !off.has(row.name))
		.map((row): JobState => {
			const last = Math.max(row.succeededAt?.getTime() ?? 0, row.failedAt?.getTime() ?? 0);
			const age = Math.max(0, now - last);
			const every = (EVERY_MINUTES as Record<string, number | undefined>)[row.name];
			let state: JobState["state"] = row.ok ? "ok" : "failed";
			if (row.name === LOST_LOGOUTS) state = age < LOSS_SHOWS_MS ? "failed" : "ok";
			else if (every !== undefined && age > (2 * every + 15) * 60_000) state = "late";
			// An outage that lasts shows again with the next one who asks.
			else if (ON_REQUEST.has(row.name) && age >= LOSS_SHOWS_MS) state = "ok";
			if (
				(row.name === CODE_MAIL || row.name === INVITATION_MAIL) &&
				row.failedAt &&
				now - row.failedAt.getTime() < MAIL_FAILURE_SHOWS_MS
			) {
				state = "failed";
			}
			if (row.name === TURNSTILE_PAGE) {
				state = row.count >= REPORTS_NOTED && age < REPORTS_WINDOW_MS ? "failed" : "ok";
			}
			return { name: row.name, ageMinutes: Math.floor(age / 60_000), state };
		});
	for (const name of broken) {
		const job = jobs.find((each) => each.name === name);
		if (job) job.state = "failed";
		else jobs.push({ name, ageMinutes: 0, state: "failed" });
	}
	return { ok: jobs.every((job) => job.state === "ok"), jobs };
}

/** `GET /health/jobs`: public and read only, for a monitor outside. */
export async function jobHealthResponse(
	request: Request,
	db: Database,
	off?: ReadonlySet<string>,
	broken?: ReadonlySet<string>,
): Promise<Response> {
	if (request.method !== "GET" && request.method !== "HEAD") {
		return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
	}
	let health: Awaited<ReturnType<typeof jobHealth>>;
	try {
		health = await jobHealth(db, off, Date.now(), broken);
	} catch (error) {
		console.warn(`could not read the jobs' health: ${errorName(error)}`);
		health = { ok: false, jobs: [] };
	}
	return Response.json(health, {
		status: health.ok ? 200 : 503,
		headers: { "Cache-Control": "public, max-age=60" },
	});
}

function errorName(error: unknown): string {
	return error instanceof Error ? error.name : "unknown";
}
