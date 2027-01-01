import { and, type Column, eq, gte, inArray, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { countLostLogouts } from "../jobs";
import type { Database } from "./index";
import { schema } from "./index";

/** D1 runs one query at a time, so one long delete would hold up everyone signing in. */
const BATCH = 1000;

/** With `lost`, each batch is counted as lost logouts in the same transaction that deletes it. */
async function pruneOlder(
	db: Database,
	table:
		| typeof schema.session
		| typeof schema.verification
		| typeof schema.oauthRefreshToken
		| typeof schema.oauthAccessToken
		| typeof schema.oauthClientAssertion
		| typeof schema.invitation
		| typeof schema.deploymentInvitation
		| typeof schema.logoutOutbox
		| typeof schema.logoutDead
		| typeof schema.auditEvent,
	column: Column,
	before: Date,
	{ lost = false } = {},
): Promise<number> {
	let removed = 0;
	for (;;) {
		const expired = db.select({ id: table.id }).from(table).where(lt(column, before)).limit(BATCH);
		const remove = db.delete(table).where(inArray(table.id, expired));
		const { meta } = lost
			? (await db.batch([countLostLogouts(db, sql`(select count(*) from ${expired})`), remove]))[1]
			: await remove.run();
		removed += meta.changes;
		if (meta.changes < BATCH) return removed;
	}
}

/**
 * Deletes tokens past their time, except those of a session that is still live: they are how
 * signing out, deleting the account or changing the password finds the apps to tell, and most apps
 * hold no refresh token, only access tokens that end within the hour. Once the session ends or
 * goes, its tokens go with the next run.
 */
async function pruneTokens(
	db: Database,
	table: typeof schema.oauthRefreshToken | typeof schema.oauthAccessToken,
	now: Date,
): Promise<number> {
	let removed = 0;
	for (;;) {
		const expired = db
			.select({ id: table.id })
			.from(table)
			.where(
				and(
					lt(table.expiresAt, now),
					or(
						isNull(table.sessionId),
						notExists(
							db
								.select({ id: schema.session.id })
								.from(schema.session)
								.where(
									and(eq(schema.session.id, table.sessionId), gte(schema.session.expiresAt, now)),
								),
						),
					),
				),
			)
			.limit(BATCH);
		const { meta } = await db.delete(table).where(inArray(table.id, expired)).run();
		removed += meta.changes;
		if (meta.changes < BATCH) return removed;
	}
}

/**
 * Runs each, also after one that failed, then throws the first failure. One after another: D1 runs one
 * query at a time, so running them together would gain nothing.
 */
async function eachInTurn(prunes: (() => Promise<unknown>)[]): Promise<void> {
	const failures: unknown[] = [];
	for (const prune of prunes) {
		try {
			await prune();
		} catch (error) {
			failures.push(error);
		}
	}
	if (failures.length) throw failures[0];
}

/**
 * How long the audit log keeps an event. Long enough to look into something noticed late, and short
 * enough for what is personal data. Stated in "Audit log" in docs/architecture.md.
 */
export const AUDIT_RETENTION_DAYS = 90;
/** Match the Queue's roughly 20-hour retry horizon without retaining session identifiers indefinitely. */
export const LOGOUT_OUTBOX_RETENTION_HOURS = 24;

/**
 * Deletes logout outbox rows past their retention, and dead-lettered logouts with them. An outbox row
 * deleted here was never handed over, so it is counted as lost. The five-minute cron runs this as well
 * as the daily one: with the daily run alone, a row written just after it would stay for nearly two days.
 * One of the two tables failing does not keep the other, as both hold session identifiers.
 */
export async function pruneLogoutOutbox(db: Database, now = new Date()): Promise<void> {
	const before = new Date(now.getTime() - LOGOUT_OUTBOX_RETENTION_HOURS * 3_600_000);
	await eachInTurn([
		async () => {
			const { logoutOutbox } = schema;
			const lost = await pruneOlder(db, logoutOutbox, logoutOutbox.createdAt, before, {
				lost: true,
			});
			if (lost > 0) console.warn(`${lost} owed logouts deleted without reaching the queue`);
		},
		() => pruneOlder(db, schema.logoutDead, schema.logoutDead.createdAt, before),
	]);
}

/**
 * Deletes sessions, verifications and tokens past their time. Better Auth removes one only when
 * something looks it up, so those nobody comes back for would otherwise stay forever: an abandoned
 * sign-up's code, a GitHub sign-in that was never finished, a device that was never used again, and
 * a row for every token an app was ever given. An invitation goes too, and with it an address that
 * may never have had anything to do with this deployment. Audit events go when they reach their age.
 * A used client assertion is kept to refuse a second use, so it goes only once the assertion itself
 * is refused as expired: the stored end is its own end plus the clock tolerance.
 *
 * Each table is pruned on its own: one that fails, a large audit log say, must not keep the others,
 * least of all the logout outbox, whose rows hold a person's pairwise subject and session. The first
 * failure is thrown once every table has had its turn.
 */
export async function pruneExpired(db: Database): Promise<void> {
	const now = new Date();
	await eachInTurn([
		() => pruneLogoutOutbox(db, now),
		() => pruneOlder(db, schema.session, schema.session.expiresAt, now),
		() => pruneOlder(db, schema.verification, schema.verification.expiresAt, now),
		// Refresh tokens first, because deleting one takes the access tokens made from it along.
		() => pruneTokens(db, schema.oauthRefreshToken, now),
		() => pruneTokens(db, schema.oauthAccessToken, now),
		// A minute later than its end: the verifier counts in whole seconds, so it takes an assertion a little longer.
		() =>
			pruneOlder(
				db,
				schema.oauthClientAssertion,
				schema.oauthClientAssertion.expiresAt,
				new Date(now.getTime() - 60_000),
			),
		() => pruneOlder(db, schema.invitation, schema.invitation.expiresAt, now),
		() => pruneOlder(db, schema.deploymentInvitation, schema.deploymentInvitation.expiresAt, now),
		() =>
			pruneOlder(
				db,
				schema.auditEvent,
				schema.auditEvent.at,
				new Date(now.getTime() - AUDIT_RETENTION_DAYS * 86_400_000),
			),
	]);
}
