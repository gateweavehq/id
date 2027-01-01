import { sql } from "drizzle-orm";
import * as v from "valibot";
import { type Database, schema } from "./db";
import { countLostLogouts } from "./jobs";
import type { OwedLogout } from "./logout-outbox";

// "Logouts an app missed" in docs/architecture.md.

const owed = v.object({ clientId: v.string(), sub: v.string(), sid: v.optional(v.string()) });

/** About 20 hours of tries, after which the person's session in that app is left to run out. */
export const ATTEMPTS = 12;

/**
 * The longest pause once the tries are used up and only the count is missing. A message older than the
 * queue's retention, 4 days unless set, is deleted and reaches no dead-letter queue. Twelve tries take
 * at most 3 days, with the longest pause of six hours each time, so the retries left in
 * `wrangler.jsonc` have to fit in the rest.
 */
const COUNT_RETRY_SECONDS = 60 * 60;

/** What the name of a dead-letter queue ends in, in `wrangler.jsonc`. */
export const DEAD_QUEUE_SUFFIX = "-dead";

export interface LogoutDelivery {
	deliver(logout: OwedLogout): Promise<"done" | "again">;
	/** The pause before the given try. */
	retryDelay(attempt: number): number;
}

/**
 * The consumer of the logout queue and of its dead-letter queue. Each message stands alone: one that
 * throws, as when D1 is away for a moment, waits as a try the app missed does, and the rest of the
 * batch goes on. Left to the Queue, the whole batch would be tried again at once, and a short fault
 * would use up every try. A message out of tries is counted as lost, whichever way the last one failed.
 * While even that cannot be written, it stays until the Queue moves it to the dead-letter queue, whose
 * consumer keeps trying.
 */
export async function consumeLogouts(
	db: Database,
	batch: MessageBatch<unknown>,
	{ deliver, retryDelay }: LogoutDelivery,
): Promise<void> {
	const dead = batch.queue.endsWith(DEAD_QUEUE_SUFFIX);
	for (const message of batch.messages) {
		const parsed = v.safeParse(owed, message.body);
		if (!parsed.success) {
			message.ack();
			continue;
		}
		const logout = parsed.output;
		const pause = retryDelay(message.attempts + 1);
		let outcome: "done" | "again" = "done";
		try {
			if (dead) await keepDeadLogout(db, message.id, logout);
			else outcome = await deliver(logout);
		} catch (error) {
			console.warn(`a queued logout failed: ${errorName(error)}`);
			outcome = "again";
		}
		if (outcome === "done") {
			message.ack();
			continue;
		}
		if (dead || message.attempts < ATTEMPTS) {
			message.retry({ delaySeconds: pause });
			continue;
		}
		try {
			await countLostLogouts(db, 1).run();
			console.warn(
				`back-channel logout to client ${logout.clientId} given up after ${message.attempts} tries`,
			);
			message.ack();
		} catch (error) {
			console.warn(`could not count a lost logout: ${errorName(error)}`);
			message.retry({ delaySeconds: Math.min(pause, COUNT_RETRY_SECONDS) });
		}
	}
}

/**
 * Keeps and counts a logout in one step, so that neither happens without the other. The Queue may
 * deliver a message twice, so the count comes first and only for an id not kept yet.
 */
async function keepDeadLogout(db: Database, id: string, logout: OwedLogout): Promise<void> {
	const { logoutDead } = schema;
	await db.batch([
		countLostLogouts(
			db,
			sql`not exists (select 1 from ${logoutDead} where ${logoutDead.id} = ${id})`,
		),
		db
			.insert(logoutDead)
			.values({ id, ...logout, sid: logout.sid ?? "", createdAt: new Date() })
			.onConflictDoNothing(),
	]);
	console.warn(`back-channel logout to client ${logout.clientId} reached the dead-letter queue`);
}

function errorName(error: unknown): string {
	return error instanceof Error ? error.name : "unknown";
}
