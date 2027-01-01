import { env } from "cloudflare:workers";
import { signJWT } from "better-auth/plugins/jwt";
import { eq } from "drizzle-orm";
import { db, getAuth } from "./auth";
import { schema } from "./db";
import { countLostLogouts, countRefusedLogout } from "./jobs";
import { consumeLogouts } from "./logout-consumer";
import { type OwedLogout, queueOrStoreLogout } from "./logout-outbox";

// "Logouts an app missed" in docs/architecture.md.

/** A back-channel logout still to deliver: who, and which session, if it is about one. */
export type UndeliveredLogout = OwedLogout;

/** The app has just had three tries over about 20 seconds, so the next waits a minute, then doubles. */
const FIRST_RETRY_SECONDS = 60;
const LONGEST_RETRY_SECONDS = 6 * 60 * 60;
const LOGOUT_TOKEN_LIFETIME_SECONDS = 120;
const DELIVERY_TIMEOUT_MS = 5_000;

function retryDelay(attempt: number): number {
	const first = Number(env.LOGOUT_RETRY_SECONDS) || FIRST_RETRY_SECONDS;
	return Math.min(first * 2 ** (attempt - 1), LONGEST_RETRY_SECONDS);
}

/**
 * Hands a logout the app missed to the queue. Only who and which session go on it, not the token: a
 * logout token lives two minutes, and apps refuse old ones, so every try signs a new one.
 */
export async function queueLogout(
	logout: UndeliveredLogout,
	delaySeconds = retryDelay(1),
): Promise<void> {
	if (!env.LOGOUTS) {
		console.warn(
			`back-channel logout to client ${logout.clientId} missed, with no queue to try again`,
		);
		await loseLogout();
		return;
	}
	try {
		await queueOrStoreLogout(db, env.LOGOUTS, logout, delaySeconds);
	} catch (error) {
		console.warn(
			`back-channel logout to client ${logout.clientId} could not be handed on: ${errorName(error)}`,
		);
		await loseLogout();
	}
}

/** A logout of a whole account, which nothing has tried yet: the queue sends it at once. */
export async function queueAccountLogout(logout: UndeliveredLogout): Promise<void> {
	await queueLogout(logout, 0);
}

/** Counts a logout that no try is left for. Never throws: signing out goes on. */
export async function loseLogout(): Promise<void> {
	try {
		await countLostLogouts(db, 1).run();
	} catch (error) {
		console.warn(`could not count a lost logout: ${errorName(error)}`);
	}
}

/** An app refused the provider's first tries. Never throws. */
export async function refusedLogout({
	clientId,
	status,
}: {
	clientId: string;
	status: number;
}): Promise<void> {
	try {
		await countRefusedLogout(db, clientId, status);
	} catch (error) {
		console.warn(`could not count a refused logout: ${errorName(error)}`);
	}
}

/** The queue's consumer: tries each logout again, and puts it back for later while the app is down. */
export async function deliverMissedLogouts(batch: MessageBatch<unknown>): Promise<void> {
	await consumeLogouts(db, batch, { deliver, retryDelay });
}

async function deliver({ clientId, sub, sid }: UndeliveredLogout): Promise<"done" | "again"> {
	// The app may have been deleted, or stopped taking logouts, since.
	const client = await db
		.select({
			uri: schema.oauthClient.backchannelLogoutUri,
			disabled: schema.oauthClient.disabled,
		})
		.from(schema.oauthClient)
		.where(eq(schema.oauthClient.clientId, clientId))
		.get();
	if (!client?.uri || client.disabled) return "done";

	const context = await getAuth().$context;
	const plugins = (context.options.plugins ?? []) as { id: string; options?: unknown }[];
	const jwt = plugins.find((plugin) => plugin.id === "jwt")?.options as
		| Parameters<typeof signJWT>[1]["options"]
		| undefined;
	const iat = Math.floor(Date.now() / 1000);
	const token = await signJWT({ context } as unknown as Parameters<typeof signJWT>[0], {
		options: jwt,
		payload: {
			iss: jwt?.jwt?.issuer ?? context.baseURL,
			aud: clientId,
			sub,
			// Left out of a logout of the whole account (section 2.4 of the specification).
			...(sid && { sid }),
			iat,
			exp: iat + LOGOUT_TOKEN_LIFETIME_SECONDS,
			jti: crypto.randomUUID(),
			events: { "http://schemas.openid.net/event/backchannel-logout": {} },
		},
		header: { typ: "logout+jwt" },
	});
	let refused: number;
	try {
		const response = await fetch(client.uri, {
			method: "POST",
			headers: {
				"Content-Type": "application/x-www-form-urlencoded",
				Accept: "application/json",
			},
			body: new URLSearchParams({ logout_token: token }),
			signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
			redirect: "manual",
		});
		if (response.status === 200 || response.status === 204) return "done";
		console.warn(`back-channel logout to client ${clientId} returned ${response.status}`);
		refused = response.status;
	} catch (error) {
		console.warn(`back-channel logout to client ${clientId} failed: ${errorName(error)}`);
		return "again";
	}
	// A timeout and a rate limit pass with time, as a fault of the app's does.
	if (refused >= 500 || refused === 408 || refused === 429) return "again";
	// A refusal would only repeat (section 2.5 of the specification). Counted before it is
	// acknowledged: a count that cannot be written throws, and the message is tried again.
	await countRefusedLogout(db, clientId, refused);
	return "done";
}

function errorName(error: unknown): string {
	return error instanceof Error ? error.name : "unknown";
}
