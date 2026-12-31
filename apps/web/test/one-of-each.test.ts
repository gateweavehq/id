import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startId } from "./id-worker";

// Two presses at once, or one form sent again after a lost answer, against the built Worker: the
// database keeps one of each, and the other request gets a clear answer and never a 500.

const origin = "https://id.test";
const PASSWORD = "a-long-password-for-tests";

let id: Awaited<ReturnType<typeof startId>>;

beforeAll(async () => {
	// Two copies of the Worker, as isolates in production are: the two requests of a test then
	// read before either has written, which one copy alone does not always do.
	id = await startId(origin, { isolates: 2 });
});

afterAll(async () => {
	await id?.dispose();
});

let clients = 0;
const newClient = () => `203.0.${Math.floor(++clients / 250)}.${(clients % 250) + 1}`;

function api(path: string, init: { cookie?: string; body?: object; isolate?: number } = {}) {
	const { cookie, body, isolate = 0 } = init;
	return id.fetchIn(isolate, `${origin}/api/auth${path}`, {
		method: body ? "POST" : "GET",
		headers: {
			origin,
			"cf-connecting-ip": newClient(),
			...(body && { "content-type": "application/json" }),
			...(cookie && { cookie }),
		},
		body: body && JSON.stringify(body),
	});
}

let people = 0;

async function newPerson({ password = true } = {}) {
	const email = `twice-${++people}@example.com`;
	await api("/email-otp/send-verification-otp", { body: { email, type: "sign-in" } });
	const otp = await vi.waitFor(
		async () => {
			const sent = (await id.emails()).find((message) => message.to === email);
			const code = /\b\d{6}\b/.exec(sent?.text ?? "")?.[0];
			if (!code) throw new Error(`No code reached ${email}`);
			return code;
		},
		{ timeout: 20_000 },
	);
	const entered = await api("/sign-in/email-otp", { body: { email, otp, name: "Ada" } });
	expect(entered.status).toBe(200);
	const { user } = (await entered.clone().json()) as { user: { id: string } };
	const cookie = entered.headers
		.getSetCookie()
		.map((each) => each.split(";")[0] ?? "")
		.filter((each) => !each.endsWith("="))
		.join("; ");
	if (password) {
		const set = await api("/account/first-password", { cookie, body: { newPassword: PASSWORD } });
		expect(set.status).toBe(200);
	}
	return { email, cookie, userId: user.id };
}

async function count(sql: string, ...values: unknown[]) {
	const row = await id.db
		.prepare(`SELECT count(*) AS n FROM ${sql}`)
		.bind(...values)
		.first<{ n: number }>();
	return row?.n;
}

async function answers(responses: Response[]) {
	const all = await Promise.all(
		responses.map(async (response) => ({
			status: response.status,
			body: (await response.json()) as Record<string, unknown>,
		})),
	);
	return all.sort((a, b) => a.status - b.status);
}

let slugs = 0;

async function newWorkspace(cookie: string) {
	const response = await api("/organization/create", {
		cookie,
		body: { name: "Acme", slug: `twice-${++slugs}` },
	});
	expect(response.status).toBe(200);
	return ((await response.json()) as { id: string }).id;
}

const appBody = (organizationId: string, extra: object = {}) => ({
	organizationId,
	name: "Wiki",
	redirectUris: ["https://wiki.example/callback"],
	...extra,
});

/**
 * The other request of two at once, made certain: its row lands after this one has read and
 * before it writes. The two requests of a real pair only sometimes meet like that in a test.
 */
async function overtaken(table: string, insert: string, run: () => Promise<Response>) {
	await id.db
		.prepare(
			`CREATE TRIGGER overtaken BEFORE INSERT ON ${table} WHEN new.id <> 'twin' BEGIN ${insert}; END`,
		)
		.run();
	try {
		return await run();
	} finally {
		await id.db.prepare("DROP TRIGGER overtaken").run();
	}
}

describe("two at once", () => {
	it("sets one first password", async () => {
		const who = await newPerson({ password: false });
		const lost = await overtaken(
			"account",
			"INSERT INTO account (id, account_id, provider_id, user_id, password, updated_at) VALUES ('twin', new.account_id, new.provider_id, new.user_id, 'x', 1)",
			() => api("/account/first-password", { cookie: who.cookie, body: { newPassword: PASSWORD } }),
		);
		expect(lost.status).toBe(409);
		expect(await lost.json()).toMatchObject({ code: "PASSWORD_ALREADY_SET" });

		const set = (newPassword: string, isolate: number) =>
			api("/account/first-password", { cookie: who.cookie, body: { newPassword }, isolate });
		const both = await answers(await Promise.all([set(PASSWORD, 0), set(`${PASSWORD}-other`, 1)]));
		expect(both[0]?.status).toBe(200);
		expect(both[1]?.status).toBeLessThan(500);
		expect(both[1]?.body.code).toBe("PASSWORD_ALREADY_SET");
		expect(await count("account WHERE user_id = ?", who.userId)).toBe(1);
	});

	it("turns on one second factor", async () => {
		const who = await newPerson();
		const enable = () =>
			api("/two-factor/enable", { cookie: who.cookie, body: { password: PASSWORD } });
		const lost = await overtaken(
			"two_factor",
			"INSERT INTO two_factor (id, secret, backup_codes, user_id) VALUES ('twin', 's', 'b', new.user_id)",
			enable,
		);
		expect(lost.status).toBe(409);
		expect(await lost.json()).toMatchObject({ code: "TWO_FACTOR_BEING_TURNED_ON" });
		// The tab that lost reloads and starts again.
		expect((await enable()).status).toBe(200);
		expect(await count("two_factor WHERE user_id = ?", who.userId)).toBe(1);
	});

	it("makes one invitation and sends no second mail", async () => {
		const owner = await newPerson();
		const organizationId = await newWorkspace(owner.cookie);
		const email = "guest@example.com";
		const invite = () =>
			api("/organization/invite-member", {
				cookie: owner.cookie,
				body: { organizationId, email, role: "member" },
			});
		const lost = await overtaken(
			"invitation",
			"INSERT INTO invitation (id, organization_id, email, status, expires_at, inviter_id) VALUES ('twin', new.organization_id, new.email, 'pending', new.expires_at, new.inviter_id)",
			invite,
		);
		expect(lost.status).toBe(409);
		expect(await lost.json()).toMatchObject({ code: "INVITATION_ALREADY_PENDING" });
		expect((await id.emails()).filter((sent) => sent.to === email)).toHaveLength(0);
		// Invited again later, and again after that one ran out.
		expect((await invite()).status).toBe(200);
		await id.db.prepare("UPDATE invitation SET expires_at = 1 WHERE email = ?").bind(email).run();
		expect((await invite()).status).toBe(200);
		expect(await count("invitation WHERE email = ? AND status = 'pending'", email)).toBe(1);
	});

	it("adds one app for one key, and shows the secret once", async () => {
		const owner = await newPerson();
		const organizationId = await newWorkspace(owner.cookie);
		const add = (isolate = 0) =>
			api("/workspaces/apps/add", {
				isolate,
				cookie: owner.cookie,
				body: appBody(organizationId, { key: "one-filled-form-0001" }),
			});
		const both = await answers(await Promise.all([add(0), add(1)]));
		expect(both.map((each) => each.status)).toEqual([200, 200]);
		expect(new Set(both.map((each) => each.body.clientId)).size).toBe(1);
		expect(both.filter((each) => each.body.clientSecret)).toHaveLength(1);
		const [again] = await answers([await add()]);
		expect(again?.body).toEqual({ clientId: both[0]?.body.clientId, clientSecret: null });
		expect(await count("oauth_client WHERE reference_id = ?", organizationId)).toBe(1);
	});

	it("holds the cap of 20 apps inside the write", async () => {
		const owner = await newPerson();
		const organizationId = await newWorkspace(owner.cookie);
		for (let n = 0; n < 19; n++) {
			await id.db
				.prepare(
					"INSERT INTO oauth_client (id, client_id, redirect_uris, reference_id, token_endpoint_auth_method) VALUES (?, ?, '[]', ?, 'client_secret_basic')",
				)
				.bind(`cap-${n}`, `cap-${n}`, organizationId)
				.run();
		}
		const lost = await overtaken(
			"oauth_client",
			"INSERT INTO oauth_client (id, client_id, redirect_uris, reference_id, token_endpoint_auth_method) VALUES ('twin', 'twin', '[]', new.reference_id, 'client_secret_basic')",
			() => api("/workspaces/apps/add", { cookie: owner.cookie, body: appBody(organizationId) }),
		);
		expect(lost.status).toBe(400);
		expect(await lost.json()).toMatchObject({
			message: expect.stringContaining("as many apps as it can hold"),
		});
		expect(await count("oauth_client WHERE reference_id = ?", organizationId)).toBe(19);
	});
});

describe("a server that already holds twins", () => {
	it("keeps one of each and then refuses another", async () => {
		const sql = readFileSync(
			new URL("../migrations/0025_one_of_each.sql", import.meta.url),
			"utf8",
		);
		const run = (statement: string) => id.db.prepare(statement).run();
		// Back to the schema before the migration, with the twins it could hold.
		for (const name of [
			"account_provider_account_unique",
			"two_factor_user_unique",
			"invitation_pending_unique",
			"oauth_client_added_key_unique",
		]) {
			await run(`DROP INDEX ${name}`);
		}
		await run("DROP TRIGGER invitation_expired_makes_way");
		await run("DROP TRIGGER oauth_client_workspace_cap");
		await run("ALTER TABLE oauth_client DROP COLUMN added_key");
		const owner = await newPerson();
		const organizationId = await newWorkspace(owner.cookie);
		const accounts = async () =>
			(
				await id.db
					.prepare("SELECT id, password FROM account WHERE user_id = ?")
					.bind(owner.userId)
					.all<{ id: string; password: string }>()
			).results;
		const first = await accounts();
		expect(first).toHaveLength(1);
		await run(
			`INSERT INTO account (id, account_id, provider_id, user_id, password, updated_at) SELECT 'later', account_id, provider_id, user_id, 'other', 1 FROM account WHERE user_id = '${owner.userId}'`,
		);
		for (const [name, expires] of [
			["soon", 4102444800000],
			["late", 4102444900000],
		] as const) {
			await run(
				`INSERT INTO two_factor (id, secret, backup_codes, user_id) VALUES ('${name}', 's', 'b', '${owner.userId}')`,
			);
			await run(
				`INSERT INTO invitation (id, organization_id, email, status, expires_at, inviter_id) VALUES ('${name}', '${organizationId}', 'twin@example.com', 'pending', ${expires}, '${owner.userId}')`,
			);
		}

		for (const statement of sql.split("--> statement-breakpoint")) await run(statement);

		const ids = async (query: string) =>
			(await id.db.prepare(query).all<{ id: string }>()).results.map((row) => row.id);
		expect(await accounts()).toEqual(first);
		expect(await ids(`SELECT id FROM two_factor WHERE user_id = '${owner.userId}'`)).toEqual([
			"soon",
		]);
		expect(
			await ids(
				"SELECT id FROM invitation WHERE email = 'twin@example.com' AND status = 'pending'",
			),
		).toEqual(["late"]);
		expect(
			await ids(
				"SELECT id FROM invitation WHERE email = 'twin@example.com' AND status = 'canceled'",
			),
		).toEqual(["soon"]);
	});
});
