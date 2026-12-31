import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb, schema } from "../db";
import { createAuth } from "./config";

let mf: Miniflare;

beforeAll(async () => {
	mf = new Miniflare(
		convertV4MiniflareOptions({
			modules: true,
			script: "export default { fetch: () => new Response() };",
			d1Databases: { DB: "auth-deployment-invitation-test" },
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

describe("inviting someone to a server whose email fails", () => {
	const email = "owner@example.com";
	const password = "a-long-test-password";

	it("says the invitation was made and its email was not sent", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const d1 = await mf.getD1Database("DB");
		const db = createDb(d1 as unknown as D1Database);
		const now = new Date();
		// The first account of a server owns it.
		await db.insert(schema.user).values({
			id: "u-owner",
			name: "Owner",
			email,
			emailVerified: true,
			createdAt: now,
			updatedAt: now,
		});
		await db.insert(schema.account).values({
			id: "a-owner",
			accountId: "u-owner",
			providerId: "credential",
			userId: "u-owner",
			password: await hashPassword(password),
			createdAt: now,
			updatedAt: now,
		});
		const auth = createAuth({
			db,
			secret: "a-test-secret-that-is-long-enough-for-better-auth",
			baseURL: "https://id.test",
			mailer: { send: () => Promise.reject(new TypeError("no route to someone@example.com")) },
		});
		const { headers } = await auth.api.signInEmail({
			body: { email, password },
			returnHeaders: true,
		});
		const cookie = headers
			.getSetCookie()
			.map((line) => line.split(";")[0])
			.join("; ");

		const response = await auth.handler(
			new Request("https://id.test/api/auth/deployment/invitations/create", {
				method: "POST",
				headers: { cookie, origin: "https://id.test", "content-type": "application/json" },
				body: JSON.stringify({ email: "someone@example.com" }),
			}),
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ email: "someone@example.com", sent: false });
		expect(await db.select().from(schema.deploymentInvitation).all()).toHaveLength(1);
		expect(warn.mock.calls.join(" ")).not.toContain("someone@example.com");
		warn.mockRestore();
	});
});
