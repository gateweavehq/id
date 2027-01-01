import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDb, schema } from "../db";
import { createAuth } from "./config";

// A workspace's page reads it after every press. Each read is a trip to the database, and once the
// membership is known the rest need nothing of each other: they went one after another.

let mf: Miniflare;

beforeAll(async () => {
	mf = new Miniflare(
		convertV4MiniflareOptions({
			modules: true,
			script: "export default { fetch: () => new Response() };",
			d1Databases: { DB: "auth-workspace-reads-test" },
		}),
	);
	const d1 = await mf.getD1Database("DB");
	const migrations = resolve(import.meta.dirname, "../../../migrations");
	for (const file of readdirSync(migrations)
		.filter((name) => name.endsWith(".sql"))
		.sort()) {
		const statements = readFileSync(join(migrations, file), "utf8")
			.split("--> statement-breakpoint")
			.map((statement) => statement.trim())
			.filter(Boolean);
		await d1.batch(statements.map((statement) => d1.prepare(statement)));
	}
});

afterAll(async () => {
	await mf?.dispose();
});

let world: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
	world = await setUp();
});

/** A database whose every statement takes a while, counting how many run at the same time. */
function slowDatabase(d1: D1Database) {
	const seen = { running: 0, most: 0, statements: [] as string[] };
	const slow = <S extends object>(statement: S, sql: string): S =>
		new Proxy(statement, {
			get(target, key) {
				const value = Reflect.get(target, key);
				if (typeof value !== "function") return value;
				if (key === "bind") return (...values: unknown[]) => slow(value.apply(target, values), sql);
				if (key === "all" || key === "first" || key === "raw" || key === "run")
					return async (...args: unknown[]) => {
						seen.running += 1;
						seen.most = Math.max(seen.most, seen.running);
						seen.statements.push(sql);
						try {
							await new Promise((done) => setTimeout(done, 20));
							return await value.apply(target, args);
						} finally {
							seen.running -= 1;
						}
					};
				return value.bind(target);
			},
		});
	const database = new Proxy(d1, {
		get(target, key) {
			const value = Reflect.get(target, key);
			if (key === "prepare") return (sql: string) => slow(value.call(target, sql), sql);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	return { database: database as unknown as D1Database, seen };
}

async function setUp() {
	const d1 = await mf.getD1Database("DB");
	const { database, seen } = slowDatabase(d1);
	const db = createDb(database);
	const auth = createAuth({
		db,
		secret: "a-test-secret-that-is-long-enough-for-better-auth",
		baseURL: "https://id.test",
		oidc: { issuer: "https://id.test", pairwiseSecret: "a-test-secret-for-each-apps-own-ids" },
	});
	const now = new Date();
	const password = "a-long-test-password";
	// Sign-up open, so that the test can add a second person who belongs to no workspace.
	await d1.prepare("UPDATE deployment SET sign_up = 'open' WHERE id = 1").run();
	for (const [id, name] of [
		["u-olive", "Olive"],
		["u-pat", "Pat"],
	] as const) {
		await db.insert(schema.user).values({
			id,
			name,
			email: `${name.toLowerCase()}@example.com`,
			emailVerified: true,
			createdAt: now,
			updatedAt: now,
		});
		await db.insert(schema.account).values({
			id: `a-${id}`,
			accountId: id,
			providerId: "credential",
			userId: id,
			password: await hashPassword(password),
			createdAt: now,
			updatedAt: now,
		});
	}
	await db
		.insert(schema.organization)
		.values({ id: "o-acme", name: "Acme", slug: "acme", createdAt: now });
	await db.insert(schema.member).values({
		id: "m-olive",
		organizationId: "o-acme",
		userId: "u-olive",
		role: "owner",
		createdAt: now,
	});
	const cookieOf = async (email: string) => {
		const { headers } = await auth.api.signInEmail({
			body: { email, password },
			returnHeaders: true,
		});
		return headers
			.getSetCookie()
			.map((line) => line.split(";")[0])
			.join("; ");
	};
	const read = (cookie: string) =>
		auth.handler(
			new Request("https://id.test/api/auth/workspaces/get?slug=acme", { headers: { cookie } }),
		);
	return { seen, cookieOf, read };
}

it("reads what a member sees together once the membership is known, and answers as before", async () => {
	const { seen, cookieOf, read } = world;
	const cookie = await cookieOf("olive@example.com");

	seen.most = 0;
	seen.statements = [];
	const response = await read(cookie);
	expect(response.status).toBe(200);
	const body = (await response.json()) as Record<string, unknown>;
	expect(body).toMatchObject({
		workspace: { slug: "acme", name: "Acme" },
		you: { role: "owner" },
		members: [{ name: "Olive", email: "olive@example.com", role: "owner" }],
		invitations: [],
		apps: [],
		machineClients: [],
		groups: [],
		appsEnabled: true,
	});
	// The session, the workspace and the membership come first, one after another; the rest at once.
	expect(seen.most).toBeGreaterThanOrEqual(4);
});

it("reads nothing more of a workspace for somebody who is not a member of it", async () => {
	const { seen, cookieOf, read } = world;
	const cookie = await cookieOf("pat@example.com");

	seen.statements = [];
	const response = await read(cookie);
	expect(response.status).toBe(404);
	expect(
		seen.statements.some((sql) => /from "invitation"|from "member" inner join "user"/i.test(sql)),
	).toBe(false);
});
