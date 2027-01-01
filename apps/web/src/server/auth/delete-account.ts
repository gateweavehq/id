import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthEndpoint,
	freshSessionMiddleware,
	sessionMiddleware,
} from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { eq, sql } from "drizzle-orm";
import { strictObject } from "#/lib/schema";
import { type DeleteAccountCheck, onlyOwnerWords, RUNS_THE_SERVER } from "../../lib/delete-account";
import type { Database } from "../db";
import { schema } from "../db";
import type { Mailer } from "../email/mailer";
import { accountDeletedEmail } from "../email/templates";
import { preferredLanguage } from "../preferred-language";
import { type AccountLogoutConfig, prepareAccountLogout } from "./account-logout";
import { type RecordEvent, whereFrom } from "./audit";
import { ownsDeployment } from "./deployment";
import { ownPasswordField, requireOwnPassword } from "./own-password";
import { noStore, parseBody } from "./workspace-access";
import { detailOf } from "./workspaces";

// "Deleting an account" in docs/architecture.md.

const DELETE_ACCOUNT = "/account/delete";
const DELETE_ACCOUNT_CHECK = "/account/delete/check";

/** What the trigger `member_delete_keeps_an_owner` would refuse, in names someone can act on. */
async function workspacesOnlyTheyOwn(
	db: Database,
	userId: string,
): Promise<{ name: string; slug: string }[]> {
	return db.all<{ name: string; slug: string }>(sql`
		SELECT organization.name AS name, organization.slug AS slug
		FROM member
		JOIN organization ON organization.id = member.organization_id
		WHERE member.user_id = ${userId}
			AND member.role = 'owner'
			AND NOT EXISTS (
				SELECT 1 FROM member AS other
				WHERE other.organization_id = member.organization_id
					AND other.role = 'owner'
					AND other.user_id <> ${userId}
			)
		ORDER BY organization.name
	`);
}

interface DeleteAccountConfig {
	db: Database;
	/** Without it, nobody is told by email. */
	mailer: Mailer | undefined;
	/** Where whoever runs this server can be reached, for the email that says to tell them. */
	reach?: string | undefined;
	record: RecordEvent;
	/** How the apps are told that the account is gone. */
	signedOut: AccountLogoutConfig | undefined;
}

/**
 * Better Auth's own `/delete-user` stays off. It lets someone with a password through without it, on a
 * recent session, and it removes a person's ways in before the row a trigger may refuse to delete.
 */
export function deleteAccountPlugin({ db, mailer, record, signedOut, reach }: DeleteAccountConfig) {
	return {
		id: "delete-account",
		endpoints: {
			/**
			 * What would stop this person deleting their account, so the page can say so before it asks
			 * for a password. It only reads, about whoever asks, and decides nothing: the endpoint below
			 * asks the same questions again when it deletes, since either answer can change in between.
			 */
			deleteAccountCheck: createAuthEndpoint(
				DELETE_ACCOUNT_CHECK,
				{ method: "GET", use: [sessionMiddleware] },
				async (ctx): Promise<DeleteAccountCheck> => {
					noStore(ctx);
					const { id } = ctx.context.session.user;
					const [runsServer, onlyOwnerOf] = await Promise.all([
						ownsDeployment(db, id),
						workspacesOnlyTheyOwn(db, id),
					]);
					return { runsServer, onlyOwnerOf };
				},
			),

			deleteAccount: createAuthEndpoint(
				DELETE_ACCOUNT,
				{ method: "POST", use: [freshSessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { session, internalAdapter } = ctx.context;
					const { user } = session;
					const body = parseBody(strictObject({ password: ownPasswordField(ctx) }), ctx.body);

					if (await ownsDeployment(db, user.id)) {
						throw APIError.from("FORBIDDEN", RUNS_THE_SERVER);
					}
					const onlyTheirs = await workspacesOnlyTheyOwn(db, user.id);
					if (onlyTheirs.length > 0) {
						throw APIError.from("FORBIDDEN", {
							code: "ONLY_OWNER_OF_WORKSPACES",
							message: onlyOwnerWords(onlyTheirs.map(({ name }) => name)),
						});
					}

					await requireOwnPassword(ctx, user.id, body.password);

					const workspaces = await db
						.select({ id: schema.organization.id, name: schema.organization.name })
						.from(schema.member)
						.innerJoin(
							schema.organization,
							eq(schema.organization.id, schema.member.organizationId),
						)
						.where(eq(schema.member.userId, user.id))
						.all();

					// Through the adapter, so the hooks tell the apps. Then one statement takes the rest, and a
					// trigger that refuses it, because someone else has just left a workspace, leaves the
					// person their account. Signing in again gets them the reason.
					// The list of apps to tell goes with the account, so it is made now.
					const tellApps = await prepareAccountLogout(
						db,
						user.id,
						signedOut,
						ctx.context.runInBackground,
					);
					await internalAdapter.deleteUserSessions(user.id);
					const gone = await db
						.delete(schema.user)
						.where(eq(schema.user.id, user.id))
						.returning({ id: schema.user.id })
						.get();
					deleteSessionCookie(ctx);
					// Another device got here first: the account has gone as asked, and that one tells people.
					if (!gone) return { deleted: true };
					await tellApps();

					const from = whereFrom(ctx.headers);
					record("account_deleted", { userId: user.id, ...from });
					for (const workspace of workspaces) {
						record("member_left", {
							userId: user.id,
							actorId: user.id,
							workspaceId: workspace.id,
							detail: detailOf(workspace.name),
							...from,
						});
					}
					if (mailer) {
						// The account has gone by now, so a failed email must not say otherwise.
						const language = preferredLanguage(ctx.headers?.get("accept-language"));
						const told = mailer
							.send({
								to: user.email,
								notice: true,
								...accountDeletedEmail({
									email: user.email,
									server: ctx.context.baseURL,
									language,
									reach,
								}),
							})
							.catch((error: unknown) => {
								const kind = error instanceof Error ? error.name : "unknown";
								console.warn(`could not send the email about a deleted account: ${kind}`);
							});
						await ctx.context.runInBackgroundOrAwait(told);
					}
					return { deleted: true };
				},
			),
		},
		rateLimit: [{ pathMatcher: (path) => path === DELETE_ACCOUNT, window: 60, max: 5 }],
	} satisfies BetterAuthPlugin;
}
