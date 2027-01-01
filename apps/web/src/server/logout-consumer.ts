import * as v from "valibot";
import { type Database, schema } from "./db";
import { countLostLogouts } from "./jobs";
import type { OwedLogout } from "./logout-outbox";

// "Logouts an app missed" in docs/architecture.md.

const owed = v.object({ clientId: v.string(), sub: v.string(), sid: v.string() });

/** About 20 hours of tries, after which the person's session in that app is left to run out. */
export const ATTEMPTS = 12;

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
 * would use up every try.
 */
export async function consumeLogouts(
	db: Database,
	batch: MessageBatch<unknown>,
	{ deliver, retryDelay }: LogoutDelivery,
): Promise<void> {
	const dead = batch.queue.endsWith(DEAD_QUEUE_SUFFIX);
	for (const message of batch.messages) {
		try {
			const parsed = v.safeParse(owed, message.body);
			if (parsed.success) {
				const logout = parsed.output;
				if (dead) {
					await keepDeadLogout(db, message.id, logout);
				} else if ((await deliver(logout)) === "again") {
					if (message.attempts < ATTEMPTS) {
						message.retry({ delaySeconds: retryDelay(message.attempts + 1) });
						continue;
					}
					await countLostLogouts(db, 1).run();
					console.warn(
						`back-channel logout to client ${logout.clientId} given up after ${ATTEMPTS} tries`,
					);
				}
			}
			message.ack();
		} catch (error) {
			const kind = error instanceof Error ? error.name : "unknown";
			console.warn(`a queued logout failed and will be tried again: ${kind}`);
			message.retry({ delaySeconds: retryDelay(message.attempts + 1) });
		}
	}
}

/** Keeps and counts a logout in one step, so that neither happens without the other. */
async function keepDeadLogout(db: Database, id: string, logout: OwedLogout): Promise<void> {
	await db.batch([
		db
			.insert(schema.logoutDead)
			.values({ id, ...logout, createdAt: new Date() })
			.onConflictDoNothing(),
		countLostLogouts(db, 1),
	]);
	console.warn(`back-channel logout to client ${logout.clientId} reached the dead-letter queue`);
}
