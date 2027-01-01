import { randomBytes } from "node:crypto";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as v from "valibot";
import {
	array,
	check,
	maxLength,
	minLength,
	pipe,
	strictObject,
	string,
	unknown,
} from "#/lib/schema";
import type { AuditEventType } from "../../lib/audit-event";
import { appName, can, type WorkspaceMachineClient } from "../../lib/workspace";
import type { Database } from "../db";
import { schema } from "../db";
import { addedKey, isFull, keepKey, madeWith } from "./added-key";
import { type RecordEvent, whereFrom } from "./audit";
import {
	noStore,
	parseBody,
	requireFreshSession,
	requireMember,
	requireRight,
	type Session,
} from "./workspace-access";

// The first slice of machine clients in docs/architecture.md. These rows are service clients: no
// redirect URIs, no user delegation, and no shared secret. The provider checks the assertions and
// their replay table; this plugin owns who may create the rows and what fixed shape they have.

const AUDIENCES_PER_CLIENT = 10;
const SCOPES_PER_CLIENT = 20;
export const MACHINE_TOKEN_SECONDS = 15 * 60;

const inWorkspace = { organizationId: pipe(string(), minLength(1), maxLength(100)) };
const aMachineClient = { ...inWorkspace, clientId: pipe(string(), minLength(1), maxLength(100)) };

const audience = pipe(
	string(),
	minLength(1, "Enter an audience."),
	maxLength(2000, "That audience is too long."),
	check((value: string) => value === value.trim(), "An audience cannot start or end with a space."),
	check((value: string) => {
		try {
			const url = new URL(value);
			return Boolean(url.protocol) && !url.hash;
		} catch {
			return false;
		}
	}, "An audience has to be an absolute URI without a fragment."),
);

/** What a person grants an app to learn or do for them. A machine acts for nobody. */
export const PERSON_SCOPES = new Set(["openid", "profile", "email", "offline_access"]);

const scope = pipe(
	string(),
	minLength(1, "Enter a scope."),
	maxLength(100, "That scope is too long."),
	check(
		(value: string) => !/[\s"\\]/.test(value),
		"A scope cannot hold space, a quote or a backslash.",
	),
	check(
		(value: string) => !PERSON_SCOPES.has(value),
		"openid, profile, email and offline_access are for people. A machine client cannot have them.",
	),
);

const details = {
	name: appName,
	/** The workspace member id, as `WorkspaceMember.id`; metadata stores the member's user id. */
	ownerId: pipe(string(), minLength(1), maxLength(100)),
	audiences: pipe(
		array(audience),
		minLength(1, "Enter at least one audience."),
		maxLength(
			AUDIENCES_PER_CLIENT,
			`A machine client can have at most ${AUDIENCES_PER_CLIENT} audiences.`,
		),
	),
	scopes: pipe(
		array(scope),
		minLength(1, "Enter at least one scope."),
		maxLength(SCOPES_PER_CLIENT, `A machine client can have at most ${SCOPES_PER_CLIENT} scopes.`),
	),
	jwks: unknown(),
};

interface MachineClientsConfig {
	db: Database;
	record: RecordEvent;
}

const EC_ALGORITHM_BY_CURVE: Record<string, string> = {
	"P-256": "ES256",
	"P-384": "ES384",
	"P-521": "ES512",
};
const PRIVATE_JWK_MEMBERS = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"];
const RSA_ALGORITHMS = /^[RP]S(?:256|384|512)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasString(value: Record<string, unknown>, name: string) {
	return typeof value[name] === "string" && value[name].length > 0;
}

/** The public half of a JWK Set, checked here so a private key is never written to the database. */
export function publicJwks(input: unknown): { keys: Record<string, unknown>[] } | undefined {
	if (!isRecord(input) || !Array.isArray(input.keys) || input.keys.length === 0) return undefined;
	for (const key of input.keys) {
		if (!isRecord(key) || PRIVATE_JWK_MEMBERS.some((name) => name in key)) return undefined;
		const kty = key.kty;
		const alg = key.alg;
		if (alg !== undefined && typeof alg !== "string") return undefined;
		if (kty === "RSA") {
			if (!hasString(key, "n") || !hasString(key, "e")) return undefined;
			if (alg !== undefined && !RSA_ALGORITHMS.test(alg)) return undefined;
		} else if (kty === "EC") {
			const curve = typeof key.crv === "string" ? key.crv : "";
			if (!EC_ALGORITHM_BY_CURVE[curve] || !hasString(key, "x") || !hasString(key, "y")) {
				return undefined;
			}
			if (alg !== undefined && alg !== EC_ALGORITHM_BY_CURVE[curve]) return undefined;
		} else if (kty === "OKP") {
			if (key.crv !== "Ed25519" || !hasString(key, "x")) return undefined;
			if (alg !== undefined && alg !== "EdDSA") return undefined;
		} else {
			return undefined;
		}
	}
	return { keys: input.keys as Record<string, unknown>[] };
}

function machineMetadata(
	metadata: unknown,
): { owner?: unknown; audiences?: unknown; scopes?: unknown } | undefined {
	try {
		const parsed = typeof metadata === "string" ? JSON.parse(metadata) : metadata;
		return isRecord(parsed) && parsed.machine === true ? parsed : undefined;
	} catch {
		return undefined;
	}
}

function stringsIn(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

/** What a workspace's admins see of its machine clients. Keys stay out: they are public but bulky. */
export async function machineClientsOf(
	db: Database,
	workspaceId: string,
): Promise<WorkspaceMachineClient[]> {
	const rows = await db
		.select({
			clientId: schema.oauthClient.clientId,
			name: schema.oauthClient.name,
			metadata: schema.oauthClient.metadata,
			createdAt: schema.oauthClient.createdAt,
		})
		.from(schema.oauthClient)
		.where(
			and(
				eq(schema.oauthClient.referenceId, workspaceId),
				eq(schema.oauthClient.tokenEndpointAuthMethod, "private_key_jwt"),
			),
		)
		.orderBy(asc(schema.oauthClient.createdAt))
		.all();
	const clients = rows.flatMap(({ metadata, ...row }) => {
		const machine = machineMetadata(metadata);
		if (!machine) return [];
		const ownerId = typeof machine.owner === "string" ? machine.owner : null;
		return [{ ...row, machine, ownerId }];
	});
	const owners = [...new Set(clients.flatMap(({ ownerId }) => (ownerId ? [ownerId] : [])))];
	const people =
		owners.length === 0
			? []
			: await db
					.select({ id: schema.user.id, name: schema.user.name })
					.from(schema.user)
					.where(inArray(schema.user.id, owners))
					.all();
	const staying =
		owners.length === 0
			? []
			: await db
					.select({ userId: schema.member.userId })
					.from(schema.member)
					.where(
						and(
							eq(schema.member.organizationId, workspaceId),
							inArray(schema.member.userId, owners),
						),
					)
					.all();
	return clients.map(({ clientId, name, ownerId, machine, createdAt }) => ({
		clientId,
		name: name ?? "",
		owner: ownerId
			? {
					name: people.find((person) => person.id === ownerId)?.name ?? null,
					stillMember: staying.some((member) => member.userId === ownerId),
				}
			: null,
		audiences: stringsIn(machine.audiences),
		scopes: stringsIn(machine.scopes),
		createdAt: createdAt?.getTime() ?? null,
	}));
}

function newMachineClientRow({
	workspace,
	name,
	ownerId,
	audiences,
	scopes,
	jwks,
	now = new Date(),
}: {
	workspace: string;
	name: string;
	ownerId: string;
	audiences: string[];
	scopes: string[];
	jwks: { keys: Record<string, unknown>[] };
	now?: Date;
}) {
	const clientId = randomBytes(24).toString("base64url");
	const uniqueAudiences = [...new Set(audiences)];
	const uniqueScopes = [...new Set(scopes)];
	const row: typeof schema.oauthClient.$inferInsert = {
		id: randomBytes(16).toString("hex"),
		clientId,
		clientSecret: null,
		disabled: false,
		skipConsent: false,
		enableEndSession: false,
		subjectType: null,
		scopes: [],
		clientCredentialsScopes: uniqueScopes,
		// The workspace owns the credential. Deleting the person named in metadata must not revoke it.
		userId: null,
		createdAt: now,
		updatedAt: now,
		name,
		redirectUris: [],
		postLogoutRedirectUris: null,
		backchannelLogoutUri: null,
		backchannelLogoutSessionRequired: false,
		tokenEndpointAuthMethod: "private_key_jwt",
		applicationType: "service",
		jwks: JSON.stringify(jwks),
		jwksUri: null,
		grantTypes: ["client_credentials"],
		responseTypes: [],
		requirePKCE: false,
		referenceId: workspace,
		metadata: {
			app: clientId,
			workspace,
			machine: true,
			owner: ownerId,
			audiences: uniqueAudiences,
			scopes: uniqueScopes,
		},
	};
	return { row, clientId, audiences: uniqueAudiences, scopes: uniqueScopes };
}

async function requireMachineClient(db: Database, workspaceId: string, clientId: string) {
	const client = await db
		.select({
			clientId: schema.oauthClient.clientId,
			name: schema.oauthClient.name,
			metadata: schema.oauthClient.metadata,
		})
		.from(schema.oauthClient)
		.where(
			and(
				eq(schema.oauthClient.clientId, clientId),
				eq(schema.oauthClient.referenceId, workspaceId),
				eq(schema.oauthClient.tokenEndpointAuthMethod, "private_key_jwt"),
			),
		)
		.get();
	if (!client || !machineMetadata(client.metadata)) {
		throw APIError.from("NOT_FOUND", {
			code: "MACHINE_CLIENT_NOT_FOUND",
			message: "That machine client is not in this workspace.",
		});
	}
	return client;
}

async function ownerIsMember(db: Database, workspaceId: string, ownerId: string) {
	const owner = await db
		.select({ id: schema.member.id, userId: schema.member.userId, name: schema.user.name })
		.from(schema.member)
		.innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
		.where(and(eq(schema.member.organizationId, workspaceId), eq(schema.member.id, ownerId)))
		.get();
	if (!owner) {
		throw APIError.from("BAD_REQUEST", {
			code: "INVALID_REQUEST",
			message: "The owner has to be a member of this workspace.",
		});
	}
	return owner;
}

async function workspaceNameOf(db: Database, workspaceId: string) {
	const row = await db
		.select({ name: schema.organization.name })
		.from(schema.organization)
		.where(eq(schema.organization.id, workspaceId))
		.get();
	return row?.name;
}

export function workspaceMachineClientsPlugin({
	db,
	record,
}: MachineClientsConfig): BetterAuthPlugin {
	function log(
		type: AuditEventType,
		ctx: GenericEndpointContext,
		session: Session,
		workspaceId: string,
		client: {
			clientId: string;
			name: string | null;
			ownerName?: string | null;
			audiences?: string[];
			scopes?: string[];
		},
	) {
		record(type, async () => ({
			userId: session.user.id,
			actorId: session.user.id,
			workspaceId,
			app: client.clientId,
			detail: JSON.stringify({
				workspace: await workspaceNameOf(db, workspaceId),
				name: client.name,
				owner: client.ownerName,
				audiences: client.audiences,
				scopes: client.scopes,
			}),
			...whereFrom(ctx.headers),
		}));
	}

	return {
		id: "workspace-machine-clients",
		endpoints: {
			addWorkspaceMachineClient: createAuthEndpoint(
				"/workspaces/machine-clients/add",
				{ method: "POST", use: [sessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { session } = ctx.context;
					const body = parseBody(
						strictObject({ ...inWorkspace, ...details, key: v.optional(addedKey) }),
						ctx.body,
					);
					const { organizationId, name, ownerId, audiences, scopes, key } = body;
					await requireMember(db, organizationId, session).then((member) =>
						requireRight(can(member, "manageApps")),
					);
					// A machine client acts with nobody watching, so making one outlasts a stolen cookie.
					requireFreshSession(session, ctx);
					const already = await madeWith(db, organizationId, key);
					if (already) return { clientId: already };
					const owner = await ownerIsMember(db, organizationId, ownerId);
					const jwks = publicJwks(body.jwks);
					if (!jwks) {
						throw APIError.from("BAD_REQUEST", {
							code: "INVALID_REQUEST",
							message: "Enter the public JWK Set, never the private key.",
						});
					}

					const made = newMachineClientRow({
						workspace: organizationId,
						name,
						ownerId: owner.userId,
						audiences,
						scopes,
						jwks,
					});
					const now = new Date();
					const statements: BatchItem<"sqlite">[] = made.audiences.map((identifier) =>
						db
							.insert(schema.oauthResource)
							.values({
								id: randomBytes(16).toString("hex"),
								identifier,
								name: identifier,
								accessTokenTtl: MACHINE_TOKEN_SECONDS,
								createdAt: now,
								updatedAt: now,
							})
							.onConflictDoNothing(),
					);
					statements.push(db.insert(schema.oauthClient).values(made.row));
					if (key) {
						// In the batch, so a key that is taken takes the whole client back with it.
						statements.push(keepKey(db, made.clientId, key));
					}
					statements.push(
						...made.audiences.map((identifier) =>
							db
								.insert(schema.oauthClientResource)
								.values({
									id: randomBytes(16).toString("hex"),
									clientId: made.clientId,
									resourceId: identifier,
									createdAt: now,
								})
								.onConflictDoNothing(),
						),
					);
					// One batch, so nobody can meet a client whose resources or links are only half written.
					try {
						await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
					} catch (error) {
						const first = await madeWith(db, organizationId, key);
						if (first) return { clientId: first };
						if (isFull(error)) {
							throw APIError.from("BAD_REQUEST", {
								code: "INVALID_REQUEST",
								message:
									"This workspace has as many machine clients as it can hold. Delete one first.",
							});
						}
						throw error;
					}
					log("machine_client_added", ctx, session, organizationId, {
						clientId: made.clientId,
						name,
						ownerName: owner.name,
						audiences: made.audiences,
						scopes: made.scopes,
					});
					return { clientId: made.clientId };
				},
			),

			deleteWorkspaceMachineClient: createAuthEndpoint(
				"/workspaces/machine-clients/delete",
				{ method: "POST", use: [sessionMiddleware] },
				async (ctx) => {
					noStore(ctx);
					const { session } = ctx.context;
					const { organizationId, clientId } = parseBody(strictObject(aMachineClient), ctx.body);
					await requireMember(db, organizationId, session).then((member) =>
						requireRight(can(member, "manageApps")),
					);
					requireFreshSession(session, ctx);
					const client = await requireMachineClient(db, organizationId, clientId);
					await db
						.delete(schema.oauthClient)
						.where(eq(schema.oauthClient.clientId, clientId))
						.run();
					log("machine_client_deleted", ctx, session, organizationId, {
						clientId,
						name: client.name,
					});
					return { clientId };
				},
			),
		},
		rateLimit: [
			{ pathMatcher: (path) => path === "/workspaces/machine-clients/add", window: 60, max: 5 },
			{
				pathMatcher: (path) => path.startsWith("/workspaces/machine-clients/"),
				window: 60,
				max: 20,
			},
		],
	} satisfies BetterAuthPlugin;
}
