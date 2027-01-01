import * as oauth from "oauth4webapi";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startId } from "./id-worker";

// Machine clients through the built Worker: a workspace admin writes the fixed client row, and an
// RFC 7523 assertion from the matching private key is the only way into client_credentials.

const origin = "https://id.test";
const issuer = new URL(origin);
const PASSWORD = "a-long-password-for-tests";
const AUDIENCE = "https://api.acme.test/";
const OTHER_AUDIENCE = "https://api.other.test/";

let id: Awaited<ReturnType<typeof startId>>;
let as: oauth.AuthorizationServer;
let clients = 0;
let people = 0;
let workspaces = 0;
let keys = 0;

const machineFetch: typeof fetch = (input, init) =>
	id.fetch(input as string, {
		...init,
		headers: {
			...Object.fromEntries(new Headers(init?.headers)),
			"cf-connecting-ip": "203.0.113.8",
		},
	});

beforeAll(async () => {
	id = await startId(origin, { settings: { OIDC_MACHINE_CLIENTS: "1" } });
	const discovered = await oauth.discoveryRequest(issuer, {
		algorithm: "oidc",
		[oauth.customFetch]: machineFetch,
	});
	as = await oauth.processDiscoveryResponse(issuer, discovered);
});

afterAll(async () => {
	await id?.dispose();
});

function newClient() {
	return `198.51.100.${++clients}`;
}

function cookieOf(response: Response): string {
	return response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0] ?? "")
		.filter(Boolean)
		.join("; ");
}

function api(path: string, init: { cookie?: string; client?: string; body?: object } = {}) {
	return id.fetch(`${origin}/api/auth${path}`, {
		method: init.body ? "POST" : "GET",
		headers: {
			origin,
			"cf-connecting-ip": init.client ?? newClient(),
			...(init.body && { "content-type": "application/json" }),
			...(init.cookie && { cookie: init.cookie }),
		},
		body: init.body && JSON.stringify(init.body),
	});
}

async function codeSentTo(email: string): Promise<string> {
	for (let attempt = 0; attempt < 100; attempt++) {
		const sent = (await id.emails()).find((message) => message.to === email);
		const code = /\b\d{6}\b/.exec(sent?.text ?? "")?.[0];
		if (code) return code;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`No code reached ${email}`);
}

async function newPerson() {
	const email = `machine-person-${++people}@example.com`;
	const client = newClient();
	await api("/email-otp/send-verification-otp", { client, body: { email, type: "sign-in" } });
	const otp = await codeSentTo(email);
	const entered = await api("/sign-in/email-otp", { client, body: { email, otp, name: "Ada" } });
	expect(entered.status).toBe(200);
	const cookie = cookieOf(entered);
	const password = await api("/account/first-password", {
		client,
		cookie,
		body: { newPassword: PASSWORD },
	});
	expect(password.status).toBe(200);
	const session = (await (await api("/get-session", { client, cookie })).json()) as {
		user: { id: string };
	};
	return { email, client, cookie, userId: session.user.id };
}

type Person = Awaited<ReturnType<typeof newPerson>>;

async function newWorkspace(owner: Person) {
	const response = await api("/organization/create", {
		cookie: owner.cookie,
		client: newClient(),
		body: { name: "Acme", slug: `machine-workspace-${++workspaces}` },
	});
	expect(response.status).toBe(200);
	const workspace = (await response.json()) as { id: string; slug: string };
	return workspace;
}

/** Brings someone in, by the invitation that a real member would get. */
async function join(person: Person, workspace: { id: string }, by: Person, role = "member") {
	const invited = await api("/organization/invite-member", {
		cookie: by.cookie,
		client: by.client,
		body: { organizationId: workspace.id, email: person.email, role },
	});
	expect(invited.status).toBe(200);
	const { id: invitationId } = (await invited.json()) as { id: string };
	const accepted = await api("/organization/accept-invitation", {
		cookie: person.cookie,
		client: person.client,
		body: { invitationId },
	});
	expect(accepted.status).toBe(200);
}

async function newKey() {
	const pair = await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
			hash: "SHA-256",
		},
		true,
		["sign", "verify"],
	);
	const kid = `machine-key-${++keys}`;
	const publicJwk = {
		...(await crypto.subtle.exportKey("jwk", pair.publicKey)),
		alg: "RS256",
		use: "sig",
		kid,
	};
	return { privateKey: pair.privateKey, publicJwk, kid };
}

type MachineKey = Awaited<ReturnType<typeof newKey>>;

async function memberIdOf(person: Person, workspace: { slug: string }) {
	const response = await api(`/workspaces/get?slug=${workspace.slug}`, {
		cookie: person.cookie,
		client: person.client,
	});
	expect(response.status).toBe(200);
	return ((await response.json()) as { you: { memberId: string } }).you.memberId;
}

async function addMachine(
	admin: Person,
	workspace: { id: string },
	key: MachineKey,
	overrides: Record<string, unknown> = {},
) {
	const response = await api("/workspaces/machine-clients/add", {
		cookie: admin.cookie,
		client: admin.client,
		body: {
			organizationId: workspace.id,
			name: "Build runner",
			ownerId: admin.userId,
			audiences: [AUDIENCE],
			scopes: ["read", "write"],
			jwks: { keys: [key.publicJwk] },
			...overrides,
		},
	});
	return {
		response,
		clientId: ((await response.clone().json()) as { clientId?: string }).clientId,
	};
}

interface Machine {
	clientId: string;
	key: MachineKey;
}

async function newMachine(
	admin: Person,
	workspace: { id: string; slug: string },
	audience = AUDIENCE,
) {
	const key = await newKey();
	const added = await addMachine(admin, workspace, key, {
		audiences: [audience],
		ownerId: await memberIdOf(admin, workspace),
	});
	expect(added.response.status).toBe(200);
	if (!added.clientId) throw new Error("The machine client was not made");
	return { clientId: added.clientId, key };
}

async function assertionBody(
	machine: Machine,
	parameters: Record<string, string>,
	modify?: (header: Record<string, unknown>, payload: Record<string, unknown>) => void,
) {
	const body = new URLSearchParams({ grant_type: "client_credentials", ...parameters });
	const authenticate = oauth.PrivateKeyJwt(
		{ key: machine.key.privateKey, kid: machine.key.kid },
		modify && { [oauth.modifyAssertion]: modify },
	);
	await authenticate(as, { client_id: machine.clientId }, body, new Headers());
	return body.toString();
}

function postToken(body: string) {
	return id.fetch(as.token_endpoint ?? "", {
		method: "POST",
		headers: {
			"content-type": "application/x-www-form-urlencoded",
			"cf-connecting-ip": "203.0.113.8",
		},
		body,
	});
}

function jwtPayload(token: string) {
	return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as Record<
		string,
		unknown
	>;
}

describe("machine clients", () => {
	it("discovery lists the grant and private_key_jwt when the feature is on", () => {
		expect(as.grant_types_supported).toContain("client_credentials");
		expect(as.token_endpoint_auth_methods_supported).toEqual([
			"client_secret_basic",
			"client_secret_post",
			"private_key_jwt",
		]);
	});

	it("a workspace admin creates one; it is audited, and a deleted client's next request fails", async () => {
		const owner = await newPerson();
		const workspace = await newWorkspace(owner);
		const admin = await newPerson();
		await join(admin, workspace, owner, "admin");
		const machine = await newMachine(admin, workspace);

		const workspaceDetails = await api(`/workspaces/get?slug=${workspace.slug}`, {
			cookie: admin.cookie,
			client: admin.client,
		});
		expect(workspaceDetails.status).toBe(200);
		expect(await workspaceDetails.json()).toMatchObject({
			apps: [],
			machineClients: [
				{
					clientId: machine.clientId,
					name: "Build runner",
					owner: { name: "Ada", stillMember: true },
					audiences: [AUDIENCE],
					scopes: ["read", "write"],
				},
			],
		});

		await id.auditEventRecorded(admin.userId, {
			type: "machine_client_added",
			app: machine.clientId,
			workspace_id: workspace.id,
		});

		const deleted = await api("/workspaces/machine-clients/delete", {
			cookie: admin.cookie,
			client: admin.client,
			body: { organizationId: workspace.id, clientId: machine.clientId },
		});
		expect(deleted.status).toBe(200);
		await id.auditEventRecorded(admin.userId, {
			type: "machine_client_deleted",
			app: machine.clientId,
			workspace_id: workspace.id,
		});

		const body = await assertionBody(machine, { resource: AUDIENCE, scope: "read" });
		const refused = await postToken(body);
		expect(refused.status).toBe(400);
		expect(await refused.json()).toMatchObject({ error: "invalid_client" });
	});

	it("makes one for one filled form, also when it is sent twice at once", async () => {
		const owner = await newPerson();
		const workspace = await newWorkspace(owner);
		const signing = await newKey();
		const once = { ownerId: await memberIdOf(owner, workspace), key: crypto.randomUUID() };
		const both = await Promise.all([
			addMachine(owner, workspace, signing, once),
			addMachine(owner, workspace, signing, once),
		]);
		expect(both.map(({ response }) => response.status)).toEqual([200, 200]);
		expect(both[0].clientId).toBeTruthy();
		expect(both[1].clientId).toBe(both[0].clientId);
		const again = await addMachine(owner, workspace, signing, once);
		expect(again.clientId).toBe(both[0].clientId);
		// Another form is another client.
		const other = await addMachine(owner, workspace, await newKey(), {
			...once,
			key: crypto.randomUUID(),
		});
		expect(other.response.status).toBe(200);
		expect(other.clientId).not.toBe(both[0].clientId);
	});

	it("keeps a workspace machine client when its named owner deletes their account", async () => {
		const owner = await newPerson();
		const workspace = await newWorkspace(owner);
		const admin = await newPerson();
		await join(admin, workspace, owner, "admin");
		const machine = await newMachine(admin, workspace);

		const deleted = await api("/account/delete", {
			cookie: admin.cookie,
			client: admin.client,
			body: { password: PASSWORD },
		});
		expect(deleted.status).toBe(200);

		const workspaceDetails = await api(`/workspaces/get?slug=${workspace.slug}`, {
			cookie: owner.cookie,
			client: owner.client,
		});
		expect(workspaceDetails.status).toBe(200);
		expect(await workspaceDetails.json()).toMatchObject({
			machineClients: [{ clientId: machine.clientId, owner: { name: null, stillMember: false } }],
		});
		const body = await assertionBody(machine, { resource: AUDIENCE, scope: "read" });
		const response = await postToken(body);
		expect(response.status).toBe(200);
	});

	it("issues a token for at most fifteen minutes, one audience and only the requested scopes", async () => {
		const admin = await newPerson();
		const workspace = await newWorkspace(admin);
		const machine = await newMachine(admin, workspace);

		const body = await assertionBody(machine, { resource: AUDIENCE, scope: "read" });
		const response = await postToken(body);
		expect(response.status).toBe(200);
		const token = (await response.json()) as {
			access_token: string;
			expires_in: number;
			scope: string;
			token_type: string;
		};
		expect(token.token_type).toBe("Bearer");
		expect(token.expires_in).toBeLessThanOrEqual(15 * 60);
		expect(token.scope).toBe("read");
		const payload = jwtPayload(token.access_token);
		expect(payload.aud).toBe(AUDIENCE);
		expect((payload.exp as number) - (payload.iat as number)).toBeLessThanOrEqual(15 * 60);
		expect(String(payload.scope)).toBe("read");
	});

	it("names the client's workspace in the token", async () => {
		const owner = await newPerson();
		const workspace = await newWorkspace(owner);
		const machine = await newMachine(owner, workspace);

		const answer = await postToken(await assertionBody(machine, { resource: AUDIENCE }));
		expect(answer.status).toBe(200);
		const { access_token: token } = (await answer.json()) as { access_token: string };
		expect(jwtPayload(token)).toMatchObject({ workspace_id: workspace.id, aud: AUDIENCE });
	});

	it("gives a machine no scope that is a person's, also one saved with it before", async () => {
		const owner = await newPerson();
		const workspace = await newWorkspace(owner);
		const key = await newKey();
		const ownerId = await memberIdOf(owner, workspace);
		for (const scope of ["openid", "profile", "email", "offline_access"]) {
			const refused = await addMachine(owner, workspace, key, { ownerId, scopes: ["read", scope] });
			expect(refused.response.status).toBe(400);
		}

		for (const [saved, kept] of [
			[["read", "openid", "email", "write"], "read write"],
			[["email"], ""],
		] as const) {
			// Someone else each time: one person's machine clients are counted.
			const other = await newPerson();
			const theirs = await newWorkspace(other);
			const machine = await newMachine(other, theirs);
			// As a row written before these were refused.
			await id.db
				.prepare("UPDATE oauth_client SET client_credentials_scopes = ? WHERE client_id = ?")
				.bind(JSON.stringify(saved), machine.clientId)
				.run();
			const answer = await postToken(await assertionBody(machine, { resource: AUDIENCE }));
			expect(answer.status).toBe(200);
			const body = (await answer.json()) as { access_token: string; scope: string };
			expect(body.scope).toBe(kept);
			expect(jwtPayload(body.access_token).scope).toBe(kept);
		}
	});

	it("refuses a plain member and an owner outside the workspace", async () => {
		const owner = await newPerson();
		const workspace = await newWorkspace(owner);
		const member = await newPerson();
		await join(member, workspace, owner);
		const key = await newKey();

		const added = await addMachine(member, workspace, key);
		expect(added.response.status).toBe(403);

		const machine = await newMachine(owner, workspace);
		const deleted = await api("/workspaces/machine-clients/delete", {
			cookie: member.cookie,
			client: member.client,
			body: { organizationId: workspace.id, clientId: machine.clientId },
		});
		expect(deleted.status).toBe(403);

		const outsider = await newPerson();
		const other = await newWorkspace(outsider);
		const outsideOwner = await addMachine(owner, workspace, key, {
			ownerId: await memberIdOf(outsider, other),
		});
		expect(outsideOwner.response.status).toBe(400);
	});

	it("refuses a shared secret, a reused jti and an expired assertion", async () => {
		const admin = await newPerson();
		const workspace = await newWorkspace(admin);
		const machine = await newMachine(admin, workspace);

		const withSecret = new URLSearchParams({
			grant_type: "client_credentials",
			client_id: machine.clientId,
			client_secret: "a-shared-secret",
			resource: AUDIENCE,
			scope: "read",
		});
		const secret = await postToken(withSecret.toString());
		expect(secret.status).toBe(400);
		expect(await secret.json()).toMatchObject({ error: "invalid_client" });

		const valid = await assertionBody(machine, { resource: AUDIENCE, scope: "read" });
		expect((await postToken(valid)).status).toBe(200);
		const replayed = await postToken(valid);
		expect(replayed.status).toBe(400);
		expect(await replayed.json()).toMatchObject({ error: "invalid_client" });

		const expired = await assertionBody(
			machine,
			{ resource: AUDIENCE, scope: "read" },
			(_header, payload) => {
				payload.exp = Math.floor(Date.now() / 1000) - 60;
			},
		);
		const old = await postToken(expired);
		expect([400, 401]).toContain(old.status);
		expect(await old.json()).toMatchObject({ error: "invalid_client" });
	});

	it("refuses more scopes, an audience the client may not call, and no audience", async () => {
		const admin = await newPerson();
		const workspace = await newWorkspace(admin);
		const machine = await newMachine(admin, workspace);
		await newMachine(admin, workspace, OTHER_AUDIENCE);

		for (const [parameters, error] of [
			[{ resource: AUDIENCE, scope: "read write extra" }, "invalid_scope"],
			[{ resource: OTHER_AUDIENCE, scope: "read" }, "invalid_target"],
			[{ scope: "read" }, "invalid_target"],
		] as const) {
			const body = await assertionBody(machine, parameters);
			const response = await postToken(body);
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({ error });
		}

		const repeated = `${await assertionBody(machine, { resource: AUDIENCE, scope: "read" })}&resource=${encodeURIComponent(OTHER_AUDIENCE)}`;
		const twice = await postToken(repeated);
		expect(twice.status).toBe(400);
		expect(await twice.json()).toMatchObject({ error: "invalid_target" });
	});

	it("rejects repeated audience fields during token input validation", async () => {
		const form = new URLSearchParams({ grant_type: "client_credentials", resource: AUDIENCE });
		form.append("resource", AUDIENCE);
		const response = await postToken(form.toString());
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error: "invalid_target" });
	});

	it("never writes a private JWK", async () => {
		const admin = await newPerson();
		const workspace = await newWorkspace(admin);
		const key = await newKey();
		const privateJwk = await crypto.subtle.exportKey("jwk", key.privateKey);
		const added = await addMachine(admin, workspace, key, {
			ownerId: await memberIdOf(admin, workspace),
			jwks: { keys: [{ ...key.publicJwk, d: privateJwk.d }] },
		});
		expect(added.response.status).toBe(400);
	});
});
