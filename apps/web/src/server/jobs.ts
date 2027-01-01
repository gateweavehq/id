import { type SQL, sql } from "drizzle-orm";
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

/** How long a lost logout shows. */
const LOSS_SHOWS_MS = 24 * 60 * 60_000;

/**
 * Keeps how a job's run went. Never throws: what ran has run, and must not fail or run again because
 * this could not be written. A cron step that is never written shows as late.
 */
export async function recordRun(
	db: Database,
	name: CronStep | typeof CODE_MAIL,
	ok: boolean,
): Promise<void> {
	const at = new Date();
	const run = ok ? { ok, succeededAt: at } : { ok, failedAt: at };
	try {
		await db
			.insert(schema.jobRun)
			.values({ name, ...run })
			.onConflictDoUpdate({ target: schema.jobRun.name, set: run })
			.run();
	} catch (error) {
		console.warn(`could not record a run of ${name}: ${errorName(error)}`);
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

export interface JobState {
	name: string;
	ageMinutes: number;
	state: "ok" | "late" | "failed";
}

/**
 * What `/health/jobs` answers: names, ages and states, and nothing else. `off` names the jobs this
 * deployment does not run. A job nothing has happened to yet is not listed.
 */
export async function jobHealth(
	db: Database,
	off: ReadonlySet<string> = new Set(),
	now = Date.now(),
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
			return { name: row.name, ageMinutes: Math.floor(age / 60_000), state };
		});
	return { ok: jobs.every((job) => job.state === "ok"), jobs };
}

/** `GET /health/jobs`: public and read only, for a monitor outside. */
export async function jobHealthResponse(
	request: Request,
	db: Database,
	off?: ReadonlySet<string>,
): Promise<Response> {
	if (request.method !== "GET" && request.method !== "HEAD") {
		return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
	}
	let health: Awaited<ReturnType<typeof jobHealth>>;
	try {
		health = await jobHealth(db, off);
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
