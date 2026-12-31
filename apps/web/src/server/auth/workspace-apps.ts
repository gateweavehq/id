import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import * as v from "valibot";
import {
	array,
	boolean,
	maxLength,
	minLength,
	picklist,
	pipe,
	strictObject,
	string,
} from "#/lib/schema";
import type { AuditEventType } from "../../lib/audit-event";
import { holdsWebAddress } from "../../lib/web-address";
import {
	appName,
	can,
	comparableName,
	keptName,
	NAME_WITH_LINK,
	type WorkspaceApp,
} from "../../lib/workspace";
import type { Database } from "../db";
import { schema } from "../db";
import { addedKey, isFull, madeWith } from "./added-key";
import {
	CLIENT_AUTH_METHODS,
	hostOfUris,
	newClientSecret,
	problemWithWorkspaceAppUris,
	workspaceAppRow,
} from "./app-row";
import { type RecordEvent, whereFrom } from "./audit";
import {
	noStore,
	parseBody,
	requireFreshSession,
	requireMember,
	requireRight,
	type Session,
} from "./workspace-access";

// "Apps a workspace adds" in docs/architecture.md. The provider's own client API stays closed: it takes
// fields from the caller that nothing here should, so these write a fixed row instead.

const REDIRECT_URIS_PER_APP = 5;

/** Names people take on trust, which no workspace's app may wear. */

const NO_APP = { code: "APP_NOT_FOUND", message: "That app is not in this workspace." };

const inWorkspace = { organizationId: pipe(string(), minLength(1), maxLength(100)) };
const anApp = { ...inWorkspace, clientId: pipe(string(), minLength(1), maxLength(100)) };
const details = {
	name: appName,
	redirectUris: pipe(
		array(pipe(string(), maxLength(2000, "That redirect URI is too long."))),
		minLength(1, "Enter where the app sends people back to."),
		maxLength(
			REDIRECT_URIS_PER_APP,
			`An app can have at most ${REDIRECT_URIS_PER_APP} redirect URIs.`,
		),
	),
};

/** Left out, these stay as they are, so that changing an app's name need not know about them. */
const library = {
	clientAuth: v.optional(picklist(CLIENT_AUTH_METHODS)),
	requirePkce: v.optional(boolean()),
};

interface AppsConfig {
	db: Database;
	/** The deployment's origin, which no app may send anyone back to. */
	issuer: string;
	record: RecordEvent;
}

/** The interactive app list and its editors share the same workspace and client type boundary. */
export function workspaceAppsIn(workspaceId: string) {
	const { referenceId, tokenEndpointAuthMethod } = schema.oauthClient;
	return and(
		eq(referenceId, workspaceId),
		or(isNull(tokenEndpointAuthMethod), ne(tokenEndpointAuthMethod, "private_key_jwt")),
	);
}

/** What a workspace's admins see of its apps. Explicit columns, so the secret's hash stays here. */
export async function appsOf(db: Database, workspaceId: string): Promise<WorkspaceApp[]> {
	const rows = await db
		.select({
			clientId: schema.oauthClient.clientId,
			name: schema.oauthClient.name,
			redirectUris: schema.oauthClient.redirectUris,
			clientAuth: schema.oauthClient.tokenEndpointAuthMethod,
			requirePkce: schema.oauthClient.requirePKCE,
			createdAt: schema.oauthClient.createdAt,
			// Not in the provider's schema, which is generated: see migrations/0012_app_added_by.sql.
			addedBy: sql<string | null>`"oauth_client"."added_by"`,
		})
		.from(schema.oauthClient)
		.where(workspaceAppsIn(workspaceId))
		.orderBy(asc(schema.oauthClient.createdAt))
		.all();
	const adders = [...new Set(rows.flatMap(({ addedBy }) => (addedBy ? [addedBy] : [])))];
	const people =
		adders.length === 0
			? []
			: await db
					.select({ id: schema.user.id, name: schema.user.name })
					.from(schema.user)
					.where(inArray(schema.user.id, adders))
					.all();
	const staying =
		adders.length === 0
			? []
			: await db
					.select({ userId: schema.member.userId })
					.from(schema.member)
					.where(
						and(
							eq(schema.member.organizationId, workspaceId),
							inArray(schema.member.userId, adders),
						),
					)
					.all();
	const named = await db
		.select({
			clientId: schema.workspaceAppGroup.clientId,
			groupId: schema.workspaceAppGroup.groupId,
		})
		.from(schema.workspaceAppGroup)
		.where(eq(schema.workspaceAppGroup.organizationId, workspaceId))
		.all();
	return rows.map(
		({ clientId, name, redirectUris, clientAuth, requirePkce, createdAt, addedBy }) => ({
			clientId,
			name: name ?? "",
			redirectUris: urisIn(redirectUris),
			groups: named.filter((row) => row.clientId === clientId).map((row) => row.groupId),
			clientAuth: clientAuth === "client_secret_post" ? clientAuth : "client_secret_basic",
			requirePkce: requirePkce !== false,
			addedAt: createdAt?.getTime() ?? null,
			addedBy: addedBy
				? {
						name: people.find((person) => person.id === addedBy)?.name ?? null,
						stillMember: staying.some((row) => row.userId === addedBy),
					}
				: null,
		}),
	);
}

function urisIn(stored: unknown): string[] {
	return Array.isArray(stored) ? stored.filter((uri) => typeof uri === "string") : [];
}

async function requireManager(db: Database, workspaceId: string, session: Session) {
	requireRight(can(await requireMember(db, workspaceId, session), "manageApps"));
}

/** One of this workspace's apps. Another's, and a first-party app, are nothing here. */
async function requireApp(db: Database, workspaceId: string, clientId: string) {
	const app = await db
		.select({
			clientId: schema.oauthClient.clientId,
			name: schema.oauthClient.name,
			redirectUris: schema.oauthClient.redirectUris,
			clientAuth: schema.oauthClient.tokenEndpointAuthMethod,
			requirePkce: schema.oauthClient.requirePKCE,
		})
		.from(schema.oauthClient)
		.where(and(eq(schema.oauthClient.clientId, clientId), workspaceAppsIn(workspaceId)))
		.get();
	if (!app) throw APIError.from("NOT_FOUND", NO_APP);
	return app;
}

function refuse(message: string): never {
	throw APIError.from("BAD_REQUEST", { code: "INVALID_REQUEST", message });
}

/**
 * An admin can call an app what they like, and people see that name when they are asked. It only
 * takes the names people already trust off the table. The screen always says whose it is and where it
 * goes, and it reaches only people who accepted an invitation to that workspace.
 */
async function requireFreeName(db: Database, name: string) {
	const firstParty = await db
		.select({ name: schema.oauthClient.name })
		.from(schema.oauthClient)
		.where(isNull(schema.oauthClient.referenceId))
		.all();
	const wanted = comparableName(name);
	if (firstParty.some((app) => app.name && comparableName(app.name) === wanted)) {
		refuse("That name belongs to an app that everyone here can use. Choose another.");
	}
}

async function workspaceNameOf(db: Database, workspaceId: string) {
	const row = await db
		.select({ name: schema.organization.name })
		.from(schema.organization)
		.where(eq(schema.organization.id, workspaceId))
		.get();
	return row?.name;
}

export function workspaceAppsPlugin({ db, issuer, record }: AppsConfig): BetterAuthPlugin {
	/** `app` is what the log resolves to a name, while the app exists, and `detail` outlives it. */
	function log(
		type: AuditEventType,
		ctx: GenericEndpointContext,
		session: Session,
		workspaceId: string,
		app: {
			clientId: string;
			name: string | null;
			redirectUris?: string[];
			clientAuth?: string | null;
			requirePkce?: boolean | null;
		},
	) {
		const from = whereFrom(ctx.headers);
		record(type, async () => ({
			userId: session.user.id,
			actorId: session.user.id,
			workspaceId,
			app: app.clientId,
			detail: JSON.stringify({
				workspace: await workspaceNameOf(db, workspaceId),
				name: app.name,
				// Where an app sends people is what someone looking into it would want to know, and so is
				// what stands between a code going astray and someone being signed in with it.
				redirectUris: app.redirectUris,
				clientAuth: app.clientAuth,
				requirePkce: app.requirePkce,
			}),
			...from,
		}));
	}

	return {
		id: "workspace-apps",
		endpoints: {
			addWorkspaceApp: createAuthEndpoint(
				"/workspaces/apps/add",
				{ method: "POST", use: [sessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { session } = ctx.context;
					const { organizationId, name, redirectUris, clientAuth, requirePkce, key } = parseBody(
						strictObject({ ...inWorkspace, ...details, ...library, key: v.optional(addedKey) }),
						ctx.body,
					);
					await requireManager(db, organizationId, session);
					// The secret it answers with gets at every member who agrees, so it outlasts a stolen cookie.
					requireFreshSession(session, ctx);
					// The same form sent again, after a lost answer or by a second press. The secret was
					// in the first answer only.
					const already = await madeWith(db, organizationId, key);
					if (already) return { clientId: already, clientSecret: null };
					const problem = problemWithWorkspaceAppUris(redirectUris, issuer);
					if (problem) refuse(problem);
					await requireFreeName(db, name);

					const { row, clientId, clientSecret } = workspaceAppRow({
						workspace: organizationId,
						name,
						redirectUris,
						addedBy: session.user.id,
						clientAuth,
						requirePkce,
					});
					const entries = Object.entries({ ...row, added_key: key ?? null });
					const columns = sql.raw(entries.map(([column]) => `"${column}"`).join(", "));
					const values = sql.join(
						entries.map(([, value]) => sql`${value}`),
						sql`, `,
					);
					try {
						await db.run(sql`INSERT INTO "oauth_client" (${columns}) VALUES (${values})`);
					} catch (error) {
						// Two at once: the database let one in, and this is the other one's answer.
						const made = await madeWith(db, organizationId, key);
						if (made) return { clientId: made, clientSecret: null };
						if (isFull(error)) {
							refuse("This workspace has as many apps as it can hold. Delete one first.");
						}
						throw error;
					}

					log("app_added", ctx, session, organizationId, {
						clientId,
						name,
						redirectUris,
						clientAuth: row.token_endpoint_auth_method,
						requirePkce: row.require_pkce === 1,
					});
					return { clientId, clientSecret };
				},
			),

			changeWorkspaceApp: createAuthEndpoint(
				"/workspaces/apps/change",
				{ method: "POST", use: [sessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { session } = ctx.context;
					const { organizationId, clientId, name, redirectUris, clientAuth, requirePkce } =
						// An app may keep a name from before addresses in names were refused.
						parseBody(strictObject({ ...anApp, ...details, name: keptName, ...library }), ctx.body);
					await requireManager(db, organizationId, session);
					const app = await requireApp(db, organizationId, clientId);
					if (name !== app.name && holdsWebAddress(name)) refuse(NAME_WITH_LINK);
					// It takes away what protects the members who use the app, so a stolen cookie should not.
					if (requirePkce === false && app.requirePkce !== false) requireFreshSession(session, ctx);
					const problem = problemWithWorkspaceAppUris(redirectUris, issuer);
					if (problem) refuse(problem);
					// People agreed to this host, and their ids in the app are computed from it. Moving would
					// send them somewhere they did not agree to, without asking, as someone new.
					if (hostOfUris(redirectUris) !== hostOfUris(urisIn(app.redirectUris))) {
						refuse("An app stays on its host. To move, add a new app there and delete this one.");
					}
					await requireFreeName(db, name);
					await db
						.update(schema.oauthClient)
						.set({
							name,
							redirectUris,
							// Left out, these are undefined, and Drizzle leaves the column alone.
							tokenEndpointAuthMethod: clientAuth,
							requirePKCE: requirePkce,
							updatedAt: new Date(),
						})
						.where(eq(schema.oauthClient.clientId, clientId))
						.run();
					log("app_changed", ctx, session, organizationId, {
						clientId,
						name,
						redirectUris,
						clientAuth: clientAuth ?? app.clientAuth,
						requirePkce: requirePkce ?? app.requirePkce,
					});
					return { clientId };
				},
			),

			replaceWorkspaceAppSecret: createAuthEndpoint(
				"/workspaces/apps/replace-secret",
				{ method: "POST", use: [sessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { session } = ctx.context;
					const { organizationId, clientId } = parseBody(strictObject(anApp), ctx.body);
					await requireManager(db, organizationId, session);
					requireFreshSession(session, ctx);
					const app = await requireApp(db, organizationId, clientId);
					const { clientSecret, hashed } = newClientSecret();
					await db
						.update(schema.oauthClient)
						.set({ clientSecret: hashed, updatedAt: new Date() })
						.where(eq(schema.oauthClient.clientId, clientId))
						.run();
					log("app_secret_replaced", ctx, session, organizationId, {
						clientId,
						name: app.name,
					});
					return { clientSecret };
				},
			),

			deleteWorkspaceApp: createAuthEndpoint(
				"/workspaces/apps/delete",
				{ method: "POST", use: [sessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { session } = ctx.context;
					const { organizationId, clientId } = parseBody(strictObject(anApp), ctx.body);
					await requireManager(db, organizationId, session);
					// It cannot be undone, and it ends everyone's access to the app.
					requireFreshSession(session, ctx);
					const app = await requireApp(db, organizationId, clientId);
					// Its tokens and consents have foreign keys to it, and go with it.
					await db
						.delete(schema.oauthClient)
						.where(eq(schema.oauthClient.clientId, clientId))
						.run();
					log("app_deleted", ctx, session, organizationId, { clientId, name: app.name });
					return { clientId };
				},
			),
		},
		rateLimit: [
			{ pathMatcher: (path) => path === "/workspaces/apps/add", window: 60, max: 5 },
			{ pathMatcher: (path) => path.startsWith("/workspaces/apps/"), window: 60, max: 20 },
		],
	} satisfies BetterAuthPlugin;
}
