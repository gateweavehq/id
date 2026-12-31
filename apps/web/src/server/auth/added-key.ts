import { eq, sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { maxLength, minLength, pipe, string } from "#/lib/schema";
import type { Database } from "../db";
import { DatabaseError } from "../db/query-failure";

/** What an add form sends once per filled form, so that the same form sent again adds nothing. */
export const addedKey = pipe(string(), minLength(16), maxLength(64));

// The column is ours and not in the provider's schema, which is generated.
const addedClient = sqliteTable("oauth_client", {
	clientId: text("client_id").notNull(),
	addedKey: text("added_key"),
});

/**
 * Writes down the key a client was made with. A query of the builder, not `db.run`: D1's batch
 * cannot bind the values of a raw statement.
 */
export function keepKey(db: Database, clientId: string, key: string) {
	return db.update(addedClient).set({ addedKey: key }).where(eq(addedClient.clientId, clientId));
}

/** The client this key already made in this workspace, if it did. */
export async function madeWith(
	db: Database,
	workspaceId: string,
	key: string | undefined,
): Promise<string | undefined> {
	if (!key) return undefined;
	const row = await db.get<{ client_id: string } | undefined>(
		sql`SELECT "client_id" FROM "oauth_client" WHERE "reference_id" = ${workspaceId} AND "added_key" = ${key}`,
	);
	return row?.client_id;
}

/** Whether the write was refused because the workspace is at its limit. */
export function isFull(error: unknown): boolean {
	return error instanceof DatabaseError && error.kind.includes("a workspace holds no more apps");
}
