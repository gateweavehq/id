import { createHash, createHmac } from "node:crypto";
import * as oauth from "oauth4webapi";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appRow, insertStatement } from "../src/server/auth/app-row";
import { PAIRWISE_SECRET, startId } from "./id-worker";

// The provider as an app meets it: a real OIDC client library (oauth4webapi) against the built
// Worker, through discovery and the JWKS, the way the products will sign people in. What the sign-in
// pages do with a person on the way is in e2e/.

const origin = "https://id.test";
const issuer = new URL(origin);
const APP_SERVER = "198.51.100.1";
const SCOPE = "openid profile email offline_access";

function storedResetIdentifier(token: string) {
	const identifier = `reset-password:${token}`;
	const hash = createHash("sha256").update(identifier).digest("base64url");
	return `reset-password-sha256:${hash}`;
}

let id: Awaited<ReturnType<typeof startId>>;
let as: oauth.AuthorizationServer;

/** An app's server calling ID. Apps share an address, as apps on one cloud can. */
const appFetch: typeof fetch = (input, init) =>
	id.fetch(input as string, {
		...init,
		headers: { ...Object.fromEntries(new Headers(init?.headers)), "cf-connecting-ip": APP_SERVER },
	});

const fromApp = { [oauth.customFetch]: appFetch };

async function discover(): Promise<oauth.AuthorizationServer> {
	const response = await oauth.discoveryRequest(issuer, { algorithm: "oidc", ...fromApp });
	return oauth.processDiscoveryResponse(issuer, response);
}

beforeAll(async () => {
	id = await startId(origin);
	as = await discover();
});

afterAll(async () => {
	await id?.dispose();
});

let clients = 0;

function newClient() {
	return `203.0.113.${++clients}`;
}

function api(path: string, init: { client: string; cookie?: string; body?: object }) {
	return id.fetch(`${origin}/api/auth${path}`, {
		method: init.body ? "POST" : "GET",
		headers: {
			origin,
			"cf-connecting-ip": init.client,
			...(init.body && { "content-type": "application/json" }),
			...(init.cookie && { cookie: init.cookie }),
		},
		body: init.body && JSON.stringify(init.body),
	});
}

function cookieOf(response: Response): string {
	return response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0] ?? "")
		.filter((cookie) => !cookie.endsWith("="))
		.join("; ");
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

interface Person {
	email: string;
	client: string;
	cookie: string;
	userId: string;
}

let people = 0;

/** Someone who has proved an address with a code, and done nothing else yet. */
async function newPersonWithOnlyACode(): Promise<Person> {
	const email = `person-${++people}@example.com`;
	const client = newClient();
	await api("/email-otp/send-verification-otp", { client, body: { email, type: "sign-in" } });
	const otp = await codeSentTo(email);
	const entered = await api("/sign-in/email-otp", { client, body: { email, otp, name: "Ada" } });
	expect(entered.status).toBe(200);
	const { user } = (await entered.clone().json()) as { user: { id: string } };
	return { email, client, cookie: cookieOf(entered), userId: user.id };
}

function choosePassword(person: Person, body: object = {}) {
	return api("/account/first-password", {
		client: person.client,
		cookie: person.cookie,
		body: { newPassword: "a-long-password-for-tests", ...body },
	});
}

async function newPerson(): Promise<Person> {
	const person = await newPersonWithOnlyACode();
	expect((await choosePassword(person)).status).toBe(200);
	return person;
}

let apps = 0;

/** Registers an app the way scripts/add-app.ts does. `row` changes what lands in the database. */
async function newApp(row: Record<string, string | number | null> = {}) {
	const host = `app-${++apps}.apps.test`;
	const redirectUri = `https://${host}/callback`;
	const made = appRow({
		app: `app-${apps}`,
		name: `App ${apps}`,
		redirectUris: [redirectUri],
		backchannelLogoutUri: `https://${host}/logout`,
	});
	await id.db.prepare(insertStatement({ ...made.row, ...row } as typeof made.row)).run();
	return {
		appId: `app-${apps}`,
		name: `App ${apps}`,
		host,
		redirectUri,
		clientId: made.clientId,
		clientSecret: made.clientSecret,
		client: { client_id: made.clientId } satisfies oauth.Client,
		auth: oauth.ClientSecretBasic(made.clientSecret),
	};
}

type App = Awaited<ReturnType<typeof newApp>>;

/** A browser arriving at the authorization endpoint, as an app would send it there. */
async function authorize(app: App, person: Person | null, params: Record<string, string> = {}) {
	const state = oauth.generateRandomState();
	const nonce = oauth.generateRandomNonce();
	const verifier = oauth.generateRandomCodeVerifier();
	const url = new URL(as.authorization_endpoint ?? "");
	url.search = new URLSearchParams({
		client_id: app.clientId,
		redirect_uri: app.redirectUri,
		response_type: "code",
		scope: SCOPE,
		state,
		nonce,
		code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
		code_challenge_method: "S256",
		...params,
	}).toString();
	const response = await id.fetch(url, {
		headers: {
			"cf-connecting-ip": person?.client ?? newClient(),
			...(person && { cookie: person.cookie }),
		},
	});
	// The harness's fetch says `sec-fetch-mode: cors` unless told otherwise, and the provider answers that
	// with where to go where a browser's navigation gets a redirect. e2e/ has the real thing.
	const { url: target } =
		response.status === 200 ? ((await response.clone().json()) as { url: string }) : { url: "" };
	const location = new URL(response.headers.get("location") ?? target ?? "/nowhere", origin);
	return { response, location, state, nonce, verifier };
}

type Authorized = Awaited<ReturnType<typeof authorize>>;

/** What an app's server does with the redirect: exchanges the code and checks all of what it gets. */
async function exchange(app: App, authorized: Authorized, client = as, from = fromApp) {
	const params = oauth.validateAuthResponse(
		client,
		app.client,
		authorized.location,
		authorized.state,
	);
	const response = await oauth.authorizationCodeGrantRequest(
		client,
		app.client,
		app.auth,
		params,
		app.redirectUri,
		authorized.verifier,
		from,
	);
	const tokens = await oauth.processAuthorizationCodeResponse(client, app.client, response, {
		expectedNonce: authorized.nonce,
		requireIdToken: true,
	});
	// Through the JWKS, though a client that got this over TLS may skip it, because the products
	// and Cloudflare Access can rely on it only if it holds.
	await oauth.validateApplicationLevelSignature(client, response, from);
	const claims = oauth.getValidatedIdTokenClaims(tokens);
	if (!claims) throw new Error("No ID token");
	return { tokens, claims };
}

async function signInToApp(app: App, person: Person) {
	return exchange(app, await authorize(app, person));
}

async function refresh(app: App, refreshToken: string | undefined) {
	const response = await oauth.refreshTokenGrantRequest(
		as,
		app.client,
		app.auth,
		refreshToken ?? "",
		fromApp,
	);
	return oauth.processRefreshTokenResponse(as, app.client, response);
}

function setEmailVerified(person: Person, verified: boolean) {
	return id.db
		.prepare("UPDATE user SET email_verified = ? WHERE id = ?")
		.bind(verified ? 1 : 0, person.userId)
		.run();
}

function expectNoCode(authorized: Authorized, app: App) {
	expect(authorized.location.searchParams.has("code")).toBe(false);
	expect(authorized.location.host).not.toBe(app.host);
}

function expectRefused(authorized: Authorized, app: App) {
	expectNoCode(authorized, app);
	expect(authorized.location.pathname).toBe("/no-access");
}

/** Whether a compact JWT's signature holds against a key in the deployment's JWKS. */
async function signatureHolds(jwt: string): Promise<boolean> {
	const [header = "", payload = "", signature = ""] = jwt.split(".");
	const { kid } = JSON.parse(Buffer.from(header, "base64url").toString()) as { kid: string };
	const response = await appFetch(as.jwks_uri ?? "");
	const { keys } = (await response.json()) as { keys: (JsonWebKey & { kid: string })[] };
	const jwk = keys.find((key) => key.kid === kid);
	if (!jwk) return false;
	const key = await crypto.subtle.importKey(
		"jwk",
		jwk,
		{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
		false,
		["verify"],
	);
	return crypto.subtle.verify(
		"RSASSA-PKCS1-v1_5",
		key,
		Buffer.from(signature, "base64url"),
		Buffer.from(`${header}.${payload}`),
	);
}

describe("discovery", () => {
	it("publishes the issuer at its root, and what a client needs", () => {
		expect(as.issuer).toBe(origin);
		expect(as.authorization_endpoint).toBe(`${origin}/api/auth/oauth2/authorize`);
		expect(as.token_endpoint).toBe(`${origin}/api/auth/oauth2/token`);
		expect(as.jwks_uri).toBe(`${origin}/api/auth/jwks`);
		expect(as.id_token_signing_alg_values_supported).toEqual(["RS256"]);
		expect(as.subject_types_supported).toEqual(["pairwise"]);
		expect(as.code_challenge_methods_supported).toEqual(["S256"]);
		expect(as.grant_types_supported).toEqual(["authorization_code", "refresh_token"]);
		expect(as.backchannel_logout_supported).toBe(true);
	});

	it("offers nobody a way to register an app", () => {
		expect(as.registration_endpoint).toBeUndefined();
	});

	it("says only what an app can use here", () => {
		const methods = ["client_secret_basic", "client_secret_post"];
		expect(as.token_endpoint_auth_methods_supported).toEqual(methods);
		expect(as.revocation_endpoint_auth_methods_supported).toEqual(methods);
		expect(as.prompt_values_supported).toEqual(["none", "login", "consent", "create"]);
		const named = Object.keys(as);
		expect(named.filter((name) => name.startsWith("dpop_"))).toEqual([]);
		expect(named.filter((name) => name.includes("_auth_signing_"))).toEqual([]);
		expect(named.filter((name) => name.startsWith("introspection_"))).toEqual([]);
	});

	it("takes the issuer from settings, whatever host a request names", async () => {
		const response = await id.fetch("https://elsewhere.test/.well-known/openid-configuration");
		const metadata = (await response.json()) as { issuer: string; token_endpoint: string };
		expect(metadata.issuer).toBe(origin);
		expect(metadata.token_endpoint).toBe(`${origin}/api/auth/oauth2/token`);
	});
});

describe("signing in to an app", () => {
	it("completes the authorization code flow with PKCE, and the ID token checks out", async () => {
		const app = await newApp();
		const person = await newPerson();
		const authorized = await authorize(app, person);
		expect(authorized.location.origin + authorized.location.pathname).toBe(app.redirectUri);

		const { tokens, claims } = await exchange(app, authorized);
		expect(claims.iss).toBe(origin);
		expect(claims.aud).toBe(app.clientId);
		expect(claims.email).toBe(person.email);
		expect(claims.email_verified).toBe(true);
		expect(claims.name).toBe("Ada");
		// Opaque, and each says what it is, should one turn up in a log.
		expect(tokens.access_token).toMatch(/^gwid_at_/);
		expect(tokens.refresh_token).toMatch(/^gwid_rt_/);
	});

	it("signs ID tokens with RS256", async () => {
		const { tokens } = await signInToApp(await newApp(), await newPerson());
		const [header = ""] = (tokens.id_token ?? "").split(".");
		expect(JSON.parse(Buffer.from(header, "base64url").toString())).toMatchObject({ alg: "RS256" });
	});

	it("gives only what the scopes ask for", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens, claims } = await exchange(
			app,
			await authorize(app, person, { scope: "openid" }),
		);
		expect(claims.email).toBeUndefined();
		expect(claims.name).toBeUndefined();
		expect(tokens.refresh_token).toBeUndefined();
	});

	it("answers userinfo for the same subject", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens, claims } = await signInToApp(app, person);
		const response = await oauth.userInfoRequest(as, app.client, tokens.access_token, fromApp);
		const info = await oauth.processUserInfoResponse(as, app.client, claims.sub, response);
		expect(info.email).toBe(person.email);
	});

	it("sends someone who is not signed in to the sign-in page, with a signed way back", async () => {
		const authorized = await authorize(await newApp(), null);
		expect(authorized.location.pathname).toBe("/login");
		expect(authorized.location.searchParams.has("sig")).toBe(true);
	});

	it("tells the app when it asks not to show anything to someone who is not signed in", async () => {
		const app = await newApp();
		const authorized = await authorize(app, null, { prompt: "none" });
		expect(authorized.location.origin + authorized.location.pathname).toBe(app.redirectUri);
		expect(authorized.location.searchParams.get("error")).toBe("login_required");
	});
});

describe("subjects", () => {
	it("gives a person a different id in each app, and never their real one", async () => {
		const person = await newPerson();
		const first = await signInToApp(await newApp(), person);
		const second = await signInToApp(await newApp(), person);
		expect(first.claims.sub).not.toBe(second.claims.sub);
		expect(first.claims.sub).not.toBe(person.userId);
		expect(second.claims.sub).not.toBe(person.userId);
	});

	it("gives two people different ids in one app, and one person the same id every time", async () => {
		const app = await newApp();
		const person = await newPerson();
		const first = await signInToApp(app, person);
		const again = await signInToApp(app, person);
		const other = await signInToApp(app, await newPerson());
		expect(again.claims.sub).toBe(first.claims.sub);
		expect(other.claims.sub).not.toBe(first.claims.sub);
	});

	// Apps key their accounts on this. If an upgrade of Better Auth derived it differently, everybody
	// would turn into a new person in every app, with nothing to show for it but this test.
	it("derives the id as it always has", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { claims } = await signInToApp(app, person);
		const expected = createHmac("sha256", PAIRWISE_SECRET)
			.update(`${app.host}.${person.userId}`)
			.digest("base64");
		expect(claims.sub).toBe(expected);
	});
});

describe("who may sign in", () => {
	it.each([
		["has no app in its metadata", "{}"],
		["has no metadata", null],
		["has an empty app", '{"app":""}'],
		["has an app that is not a name", '{"app":5}'],
	])("refuses everybody an app that %s", async (_case, metadata) => {
		const app = await newApp({ metadata });
		expectRefused(await authorize(app, await newPerson()), app);
	});

	it("gives no code for an app whose metadata is not JSON", async () => {
		const app = await newApp({ metadata: "not json" });
		expectNoCode(await authorize(app, await newPerson()), app);
	});

	it("tells the app when a refused person arrives with nothing to be shown", async () => {
		const app = await newApp();
		const person = await newPerson();
		await setEmailVerified(person, false);
		const authorized = await authorize(app, person, { prompt: "none" });
		expect(authorized.location.origin + authorized.location.pathname).toBe(app.redirectUri);
		expect(authorized.location.searchParams.has("code")).toBe(false);
		expect(authorized.location.searchParams.get("error")).toBe("interaction_required");
	});

	it("refuses a person without a verified address", async () => {
		const app = await newApp();
		const person = await newPerson();
		await setEmailVerified(person, false);
		expectRefused(await authorize(app, person), app);
	});

	it("lets the same person in once the address is verified", async () => {
		const app = await newApp();
		const person = await newPerson();
		await setEmailVerified(person, false);
		expectRefused(await authorize(app, person), app);
		await setEmailVerified(person, true);
		const { claims } = await signInToApp(app, person);
		expect(claims.email).toBe(person.email);
	});

	it("refuses a code that was issued before the person was refused", async () => {
		const app = await newApp();
		const person = await newPerson();
		const authorized = await authorize(app, person);
		await setEmailVerified(person, false);
		await expect(exchange(app, authorized)).rejects.toMatchObject({ error: "invalid_grant" });
	});

	it("refuses a code when the app can no longer be named", async () => {
		const app = await newApp();
		const authorized = await authorize(app, await newPerson());
		await id.db
			.prepare("UPDATE oauth_client SET metadata = NULL WHERE client_id = ?")
			.bind(app.clientId)
			.run();
		await expect(exchange(app, authorized)).rejects.toMatchObject({ error: "invalid_grant" });
	});

	it("refuses to refresh for someone refused since they signed in", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		await setEmailVerified(person, false);
		await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject({
			error: "invalid_grant",
		});
	});

	it("does not let a refused person continue past the page that refused them", async () => {
		const app = await newApp();
		const person = await newPerson();
		await setEmailVerified(person, false);
		const refused = await authorize(app, person);
		expectRefused(refused, app);
		const oauthQuery = refused.location.search.slice(1);

		for (const [path, body] of [
			["/oauth2/continue", { postLogin: true }],
			["/oauth2/continue", { selected: true }],
			["/oauth2/continue", { created: true }],
			["/oauth2/consent", { accept: true }],
		] as const) {
			const response = await api(path, {
				client: person.client,
				cookie: person.cookie,
				body: { ...body, oauth_query: oauthQuery },
			});
			const text = await response.text();
			expect(text).not.toContain("code=");
			expect(text).not.toContain(app.redirectUri);
		}
	});
});

describe("someone who has only proved an address", () => {
	/** The signed query of the page someone was sent to, which a page sends back with every POST. */
	function signedQuery({ location }: Authorized): string {
		return location.search.slice(1);
	}

	async function carryOn(person: Person, authorized: Authorized) {
		const response = await api("/oauth2/continue", {
			client: person.client,
			cookie: person.cookie,
			body: { created: true, oauth_query: signedQuery(authorized) },
		});
		expect(response.status).toBe(200);
		const { url } = (await response.json()) as { url: string };
		return new URL(url, origin);
	}

	it("chooses a password before the app hears of them", async () => {
		const app = await newApp();
		const { location } = await authorize(app, await newPersonWithOnlyACode());
		expect(location.pathname).toBe("/welcome");
		expect(location.searchParams.has("code")).toBe(false);
	});

	it("is not sent there by an app that asked to show nothing", async () => {
		const app = await newApp();
		const { location } = await authorize(app, await newPersonWithOnlyACode(), { prompt: "none" });
		expect(location.host).toBe(app.host);
		expect(location.searchParams.get("error")).toBe("interaction_required");
		expect(location.searchParams.has("code")).toBe(false);
	});

	it("cannot just say they are done", async () => {
		const app = await newApp();
		const person = await newPersonWithOnlyACode();
		const next = await carryOn(person, await authorize(app, person));
		expect(next.pathname).toBe("/welcome");
		expect(next.searchParams.has("code")).toBe(false);
	});

	it("reaches the app once they have a password", async () => {
		const app = await newApp();
		const person = await newPersonWithOnlyACode();
		const authorized = await authorize(app, person);

		const chosen = await choosePassword(person, { oauth_query: signedQuery(authorized) });
		expect(chosen.status).toBe(200);

		const location = await carryOn(person, authorized);
		expect(location.host).toBe(app.host);
		const { claims } = await exchange(app, { ...authorized, location });
		expect(claims.email).toBe(person.email);
	});

	it("sets no password from a page that has run out", async () => {
		const app = await newApp();
		const person = await newPersonWithOnlyACode();
		const stale = new URLSearchParams(signedQuery(await authorize(app, person)));
		stale.set("exp", "1");

		const chosen = await choosePassword(person, { oauth_query: stale.toString() });
		expect(chosen.status).toBe(400);
		expect(await chosen.json()).toMatchObject({ error: "invalid_signature" });
		// Nothing happened, so the next page they get, once they start again, can still ask.
		expect((await authorize(app, person)).location.pathname).toBe("/welcome");
	});
});

describe("an app asking for an account to be made", () => {
	it("sends someone who is not signed in to the page that sends them to sign up", async () => {
		const app = await newApp();
		const { location } = await authorize(app, null, { prompt: "create" });
		expect(location.pathname).toBe("/welcome");
		expect(location.searchParams.get("prompt")).toBe("create");
	});

	it("lets someone with an account through once told they are done", async () => {
		const app = await newApp();
		const person = await newPerson();
		const authorized = await authorize(app, person, { prompt: "create" });
		expect(authorized.location.pathname).toBe("/welcome");

		const response = await api("/oauth2/continue", {
			client: person.client,
			cookie: person.cookie,
			body: { created: true, oauth_query: authorized.location.search.slice(1) },
		});
		const { url } = (await response.json()) as { url: string };
		const location = new URL(url, origin);
		expect(location.host).toBe(app.host);
		const { claims } = await exchange(app, { ...authorized, location });
		expect(claims.email).toBe(person.email);
	});
});

describe("what an app must get right", () => {
	it("insists on PKCE", async () => {
		const app = await newApp();
		const authorized = await authorize(app, await newPerson(), {
			code_challenge: "",
			code_challenge_method: "",
		});
		expect(authorized.location.searchParams.has("code")).toBe(false);
	});

	it("refuses the wrong verifier", async () => {
		const app = await newApp();
		const authorized = await authorize(app, await newPerson());
		await expect(
			exchange(app, { ...authorized, verifier: oauth.generateRandomCodeVerifier() }),
		).rejects.toMatchObject({ error: "invalid_grant" });
	});

	it("takes a code only once", async () => {
		const app = await newApp();
		const authorized = await authorize(app, await newPerson());
		await exchange(app, authorized);
		await expect(exchange(app, authorized)).rejects.toMatchObject({ error: "invalid_grant" });
	});

	it.each([
		["another host", (uri: string) => uri.replace(".apps.test", ".elsewhere.test")],
		["a longer path", (uri: string) => `${uri}/more`],
		["a query added", (uri: string) => `${uri}?next=/`],
	])("never sends a code to %s", async (_case, change) => {
		const app = await newApp();
		const redirect = change(app.redirectUri);
		const authorized = await authorize(app, await newPerson(), { redirect_uri: redirect });
		expect(authorized.location.searchParams.has("code")).toBe(false);
		expect(authorized.location.href.startsWith(redirect)).toBe(false);
	});

	it("refuses a wrong secret, and the right one without its prefix", async () => {
		const app = await newApp();
		const person = await newPerson();
		for (const secret of ["gwid_cs_wrong", app.clientSecret.replace("gwid_cs_", "")]) {
			await expect(
				exchange({ ...app, auth: oauth.ClientSecretBasic(secret) }, await authorize(app, person)),
			).rejects.toMatchObject({ status: 401 });
		}
	});

	it("refuses a code issued to another app", async () => {
		const app = await newApp();
		const other = await newApp();
		const authorized = await authorize(app, await newPerson());
		await expect(
			exchange({ ...other, redirectUri: app.redirectUri }, authorized),
		).rejects.toMatchObject({ error: "invalid_grant" });
	});

	it("refuses a disabled app", async () => {
		const app = await newApp({ disabled: 1 });
		const authorized = await authorize(app, await newPerson());
		expect(authorized.location.searchParams.has("code")).toBe(false);
	});
});

describe("refresh tokens", () => {
	it("rotates them", async () => {
		const app = await newApp();
		const { tokens, claims } = await signInToApp(app, await newPerson());
		const refreshed = await refresh(app, tokens.refresh_token);
		expect(refreshed.refresh_token).toMatch(/^gwid_rt_/);
		expect(refreshed.refresh_token).not.toBe(tokens.refresh_token);
		expect(refreshed.access_token).not.toBe(tokens.access_token);
		expect(oauth.getValidatedIdTokenClaims(refreshed)?.sub).toBe(claims.sub);
	});

	it("takes a used one for a theft, and revokes the lot", async () => {
		const app = await newApp();
		const { tokens } = await signInToApp(app, await newPerson());
		const refreshed = await refresh(app, tokens.refresh_token);
		await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject({
			error: "invalid_grant",
		});
		await expect(refresh(app, refreshed.refresh_token)).rejects.toMatchObject({
			error: "invalid_grant",
		});
	});

	it("are for the app they were issued to", async () => {
		const { tokens } = await signInToApp(await newApp(), await newPerson());
		await expect(refresh(await newApp(), tokens.refresh_token)).rejects.toMatchObject({
			error: "invalid_grant",
		});
	});
});

describe("the audit log", () => {
	it("records an app learning who someone is, and not each time it refreshes", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		await id.auditEventRecorded(person.userId, { type: "app_sign_in", app: app.appId, ip: null });

		await refresh(app, tokens.refresh_token);
		// Something later, by the same path.
		await setEmailVerified(person, false);
		await authorize(app, person);
		await id.auditEventRecorded(person.userId, { type: "refused", app: app.appId });
		const events = await id.auditEvents(person.userId);
		expect(events.filter(({ type }) => type === "app_sign_in").length).toBe(1);
	});

	it("records someone being refused on the way to an app", async () => {
		const app = await newApp();
		const person = await newPerson();
		await setEmailVerified(person, false);
		expectRefused(await authorize(app, person), app);
		await id.auditEventRecorded(person.userId, {
			type: "refused",
			app: app.appId,
			detail: "authorization",
			ip: person.client,
		});
		const events = await id.auditEvents(person.userId);
		expect(events.filter(({ type }) => type === "app_sign_in")).toEqual([]);
	});

	it("records someone refused when an app refreshes their tokens", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		await setEmailVerified(person, false);
		await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject({
			error: "invalid_grant",
		});
		await id.auditEventRecorded(person.userId, {
			type: "refused",
			app: app.appId,
			detail: "refresh_token",
		});
	});

	it("records an app repeating a refused refresh once, not each time", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		await setEmailVerified(person, false);
		await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject({
			error: "invalid_grant",
		});
		await id.auditEventRecorded(person.userId, {
			type: "refused",
			app: app.appId,
			detail: "refresh_token",
		});

		for (let attempt = 0; attempt < 3; attempt++) {
			await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject({
				error: "invalid_grant",
			});
		}
		// Something later, by another path, so the repeats have had their chance to be written.
		expectRefused(await authorize(app, person), app);
		await id.auditEventRecorded(person.userId, {
			type: "refused",
			app: app.appId,
			detail: "authorization",
		});
		const refreshes = (await id.auditEvents(person.userId)).filter(
			({ type, detail }) => type === "refused" && detail === "refresh_token",
		);
		expect(refreshes).toHaveLength(1);
	});

	it.each([
		[true, "consent_granted"],
		[false, "consent_denied"],
	])("records the answer to asking for consent: %s", async (accept, type) => {
		const app = await newApp({ skip_consent: 0 });
		const person = await newPerson();
		const asked = await authorize(app, person);
		expect(asked.location.pathname).toBe("/consent");
		const answered = await api("/oauth2/consent", {
			client: person.client,
			cookie: person.cookie,
			body: { accept, oauth_query: asked.location.search.slice(1) },
		});
		expect(answered.status).toBe(200);
		await id.auditEventRecorded(person.userId, { type, app: app.appId, ip: person.client });
	});

	it("records no revoking that was refused", async () => {
		const app = await newApp();
		const { tokens } = await signInToApp(app, await newPerson());
		const refused = await oauth.revocationRequest(
			as,
			app.client,
			oauth.ClientSecretBasic("not-its-secret"),
			tokens.refresh_token ?? "",
			fromApp,
		);
		expect(refused.status).toBeGreaterThanOrEqual(400);
		// Something later, from the same app.
		const accepted = await oauth.revocationRequest(
			as,
			app.client,
			app.auth,
			tokens.refresh_token ?? "",
			fromApp,
		);
		expect(accepted.status).toBe(200);

		const revoked = async () => {
			const { results } = await id.db
				.prepare("SELECT id FROM audit_event WHERE type = 'token_revoked' AND app = ?")
				.bind(app.appId)
				.all();
			return results.length;
		};
		await vi.waitFor(async () => expect(await revoked()).toBeGreaterThan(0), { timeout: 20_000 });
		expect(await revoked()).toBe(1);
	});

	it("records an app revoking a token, and keeps none of its secret", async () => {
		const app = await newApp();
		const { tokens } = await signInToApp(app, await newPerson());
		const response = await oauth.revocationRequest(
			as,
			app.client,
			app.auth,
			tokens.refresh_token ?? "",
			fromApp,
		);
		expect(response.status).toBe(200);
		const revoked = () =>
			id.db
				.prepare("SELECT * FROM audit_event WHERE type = 'token_revoked' AND app = ?")
				.bind(app.appId)
				.first<Record<string, unknown>>();
		await vi.waitFor(async () => expect(await revoked()).toMatchObject({ ip: APP_SERVER }), {
			timeout: 20_000,
		});
		const row = JSON.stringify(await revoked());
		expect(row).not.toContain(app.clientSecret);
		expect(row).not.toContain(tokens.refresh_token ?? "");
	});

	it("shows someone's activity whatever another client's metadata holds", async () => {
		await newApp({ metadata: "not json" });
		const app = await newApp();
		const person = await newPerson();
		await signInToApp(app, person);
		await id.auditEventRecorded(person.userId, { type: "app_sign_in" });
		const response = await api("/account/activity", person);
		expect(response.status).toBe(200);
	});

	it("names the app in someone's own activity, by its id once it has gone", async () => {
		const app = await newApp();
		const person = await newPerson();
		await signInToApp(app, person);
		await id.auditEventRecorded(person.userId, { type: "app_sign_in" });

		const namesShown = async () => {
			const response = await api("/account/activity", person);
			const { events } = (await response.json()) as {
				events: { type: string; app: string | null }[];
			};
			return events.find(({ type }) => type === "app_sign_in")?.app;
		};
		expect(await namesShown()).toBe(app.name);

		await id.db.prepare("DELETE FROM oauth_client WHERE client_id = ?").bind(app.clientId).run();
		expect(await namesShown()).toBe(app.appId);
	});
});

// The account page's list of where an account is in use. It reads the person's own rows of the log.
describe("the products someone uses", () => {
	interface Product {
		app: string;
		name: string;
		host: string | null;
		openUrl: string | null;
		lastSignIn: string;
	}

	async function productsOf(person: Person) {
		const response = await api("/account/products", person);
		expect(response.status).toBe(200);
		return ((await response.json()) as { products: Product[] }).products;
	}

	async function signedIn(app: App, person: Person) {
		await signInToApp(app, person);
		await id.auditEventRecorded(person.userId, { type: "app_sign_in", app: app.appId });
	}

	it("lists an app once someone has signed in to it, with where it is registered", async () => {
		const app = await newApp();
		const person = await newPerson();
		expect(await productsOf(person)).toEqual([]);

		await signedIn(app, person);
		const response = await api("/account/products", person);
		expect(response.headers.get("cache-control")).toContain("no-store");
		const text = await response.text();
		expect((JSON.parse(text) as { products: Product[] }).products).toEqual([
			{
				app: app.appId,
				name: app.name,
				host: app.host,
				openUrl: `https://${app.host}`,
				lastSignIn: expect.any(String),
			},
		]);
		expect(text).not.toContain(app.clientId);
		expect(text).not.toContain(app.clientSecret);
	});

	it("shows only what this person signed in to, whoever else signed in to what", async () => {
		const [theirs, another] = [await newApp(), await newApp()];
		const [person, someoneElse, nobody] = [await newPerson(), await newPerson(), await newPerson()];
		await signedIn(theirs, person);
		await signedIn(another, someoneElse);

		expect((await productsOf(person)).map(({ app }) => app)).toEqual([theirs.appId]);
		expect((await productsOf(someoneElse)).map(({ app }) => app)).toEqual([another.appId]);
		expect(await productsOf(nobody)).toEqual([]);
	});

	it("refuses anyone who is not signed in", async () => {
		const response = await api("/account/products", { client: newClient() });
		expect(response.status).toBe(401);
		expect(await response.text()).not.toContain("products");
	});

	it("puts the latest sign-in first", async () => {
		const [first, second] = [await newApp(), await newApp()];
		const person = await newPerson();
		await signedIn(first, person);
		await signedIn(second, person);
		// The log's own clock, since two sign-ins in a test can share a millisecond.
		await id.db
			.prepare("UPDATE audit_event SET at = at - 60000 WHERE user_id = ? AND app = ?")
			.bind(person.userId, first.appId)
			.run();
		expect((await productsOf(person)).map(({ app }) => app)).toEqual([second.appId, first.appId]);
	});

	// A link out of the account page is worth something to whoever could choose where it goes.
	it("leads to where the app is registered, whatever the log or a request says", async () => {
		const app = await newApp();
		const person = await newPerson();
		await signedIn(app, person);
		await id.db
			.prepare("UPDATE audit_event SET detail = ?, ip = ? WHERE user_id = ? AND app = ?")
			.bind("https://elsewhere.test/", "https://elsewhere.test/", person.userId, app.appId)
			.run();
		const response = await id.fetch(
			`${origin}/api/auth/account/products?openUrl=https://elsewhere.test&redirect_uri=https://elsewhere.test`,
			{ headers: { cookie: person.cookie, "cf-connecting-ip": person.client } },
		);
		const { products } = (await response.json()) as { products: Product[] };
		expect(products.map(({ openUrl }) => openUrl)).toEqual([`https://${app.host}`]);
	});

	it.each(["javascript:alert(1)", "myapp://cb", "data:text/html,hello"])(
		"has no link and no host for an app registered at %s",
		async (uri) => {
			const app = await newApp();
			const person = await newPerson();
			await signedIn(app, person);
			await id.db
				.prepare("UPDATE oauth_client SET redirect_uris = ? WHERE client_id = ?")
				.bind(JSON.stringify([uri]), app.clientId)
				.run();
			// A custom scheme's "host" is a word like `cb`, which reads as nothing to anyone.
			expect(await productsOf(person)).toEqual([
				expect.objectContaining({ app: app.appId, openUrl: null, host: null }),
			]);
		},
	);

	// An app registered for a developer's machine first sent everyone to that machine.
	it("leads to the app's https address, though an http one is registered before it", async () => {
		const app = await newApp();
		const person = await newPerson();
		await signedIn(app, person);
		await id.db
			.prepare("UPDATE oauth_client SET redirect_uris = ? WHERE client_id = ?")
			.bind(
				JSON.stringify(["http://localhost:4710/callback", `https://${app.host}/callback`]),
				app.clientId,
			)
			.run();
		expect(await productsOf(person)).toEqual([
			expect.objectContaining({ openUrl: `https://${app.host}`, host: app.host }),
		]);
	});

	it("leaves out an app that is switched off, gone or unreadable", async () => {
		const [off, gone, unreadable, kept] = [
			await newApp(),
			await newApp(),
			await newApp(),
			await newApp(),
		];
		const person = await newPerson();
		for (const app of [off, gone, unreadable, kept]) await signedIn(app, person);
		await id.db
			.prepare("UPDATE oauth_client SET disabled = 1 WHERE client_id = ?")
			.bind(off.clientId)
			.run();
		await id.db.prepare("DELETE FROM oauth_client WHERE client_id = ?").bind(gone.clientId).run();
		await id.db
			.prepare("UPDATE oauth_client SET metadata = ? WHERE client_id = ?")
			.bind("not json", unreadable.clientId)
			.run();
		expect((await productsOf(person)).map(({ app }) => app)).toEqual([kept.appId]);
	});

	it("forgets a product when the log has let go of the sign-in", async () => {
		const app = await newApp();
		const person = await newPerson();
		await signedIn(app, person);
		await id.db
			.prepare("DELETE FROM audit_event WHERE user_id = ? AND type = 'app_sign_in'")
			.bind(person.userId)
			.run();
		expect(await productsOf(person)).toEqual([]);
	});
});

describe("what nobody gets", () => {
	it("hands out no JWT holding someone's real id", async () => {
		const person = await newPerson();
		const session = await api("/token", { client: person.client, cookie: person.cookie });
		expect(session.status).toBe(404);
	});

	// A JWT access token's subject is the real id, whatever the app's subject type, so asking for one
	// would undo pairwise subjects. The provider always accepts its own userinfo endpoint as a
	// resource, which is the case that matters. An app may name one at any of these steps.
	it.each([
		"https://api.elsewhere.test",
		origin,
		`${origin}/api/auth`,
		`${origin}/api/auth/oauth2/userinfo`,
	])("refuses every step that names %s as a resource", async (resource) => {
		const app = await newApp();
		const person = await newPerson();
		const toToken = { ...fromApp, additionalParameters: { resource } };

		const named = await authorize(app, person, { resource });
		expect(named.response.status).toBe(400);
		expect(named.location.searchParams.has("code")).toBe(false);

		const authorized = await authorize(app, person);
		const atExchange = await oauth.authorizationCodeGrantRequest(
			as,
			app.client,
			app.auth,
			oauth.validateAuthResponse(as, app.client, authorized.location, authorized.state),
			app.redirectUri,
			authorized.verifier,
			toToken,
		);
		expect(atExchange.status).toBe(400);
		expect(await atExchange.json()).toMatchObject({ error: "invalid_target" });

		const { tokens } = await signInToApp(app, person);
		const atRefresh = await oauth.refreshTokenGrantRequest(
			as,
			app.client,
			app.auth,
			tokens.refresh_token ?? "",
			toToken,
		);
		expect(atRefresh.status).toBe(400);
		expect(await atRefresh.json()).toMatchObject({ error: "invalid_target" });
	});

	it("has no introspection, which would tell an app the session behind a token", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		const response = await appFetch(`${origin}/api/auth/oauth2/introspect`, {
			method: "POST",
			headers: {
				authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}`,
				"content-type": "application/x-www-form-urlencoded",
			},
			body: new URLSearchParams({ token: tokens.access_token }),
		});
		expect(response.status).toBe(404);
		expect(await response.text()).not.toContain(person.userId);

		const discovery = await appFetch(`${origin}/.well-known/openid-configuration`);
		expect(discovery.status).toBe(200);
		const offered = Object.keys((await discovery.json()) as object);
		expect(offered).toContain("token_endpoint");
		expect(offered.filter((name) => name.startsWith("introspection"))).toEqual([]);
	});

	it("says it takes no claims parameter, which it does not", async () => {
		const discovery = await appFetch(`${origin}/.well-known/openid-configuration`);
		const metadata = (await discovery.json()) as { claims_parameter_supported?: boolean };
		expect(metadata.claims_parameter_supported).toBe(false);
	});

	// The provider's own say what it can do rather than what is open here. They are for its server's use
	// only, which is all that keeps them from being read, so a new version that changed that would show.
	it.each(["/.well-known/openid-configuration", "/.well-known/oauth-authorization-server"])(
		"has no second discovery document at %s",
		async (path) => {
			expect((await appFetch(`${origin}/api/auth${path}`)).status).toBe(404);
		},
	);

	it.each([
		"/token",
		"/oauth2/introspect",
		"/oauth2/public-client",
		"/.well-known/openid-configuration",
	])("keeps %s closed however it is written", async (path) => {
		const encoded = `/%${path.charCodeAt(1).toString(16)}${path.slice(2)}`;
		const spellings = [
			`/api/auth${path}/`,
			`/api/auth/${path}`,
			`/api/auth${encoded}`,
			`/api/auth${path.toUpperCase()}`,
		];
		for (const spelling of spellings) {
			for (const method of ["GET", "POST"]) {
				const answer = await appFetch(`${origin}${spelling}`, {
					method,
					redirect: "manual",
					headers: { origin, "content-type": "application/x-www-form-urlencoded" },
					...(method === "POST" && { body: "token=nothing" }),
				});
				expect([spelling, method, answer.status]).toEqual([spelling, method, 404]);
			}
		}
	});

	// The framework tidies addresses, and `//somewhere.else/` tidied badly would be a link away from here.
	it.each([
		"//evil.example/",
		"///evil.example/",
		"/\\evil.example/",
		"/.//evil.example/",
		"/%2F%2Fevil.example/",
	])("sends nobody away for writing an address as %s", async (path) => {
		const answer = await appFetch(`${origin}${path}`, { redirect: "manual" });
		const where = answer.headers.get("location");
		expect(where).not.toBeNull();
		expect(new URL(where ?? "", origin).origin).toBe(origin);
	});

	it("lets no signed-in person make, read or change an app", async () => {
		const app = await newApp();
		const person = await newPerson();
		const before = await id.db.prepare("SELECT * FROM oauth_client ORDER BY id").all();

		for (const [path, body] of [
			["/oauth2/create-client", { redirect_uris: ["https://evil.apps.test/cb"] }],
			["/admin/oauth2/create-client", { redirect_uris: ["https://evil.apps.test/cb"] }],
			["/oauth2/register", { redirect_uris: ["https://evil.apps.test/cb"] }],
			["/oauth2/update-client", { client_id: app.clientId, update: { name: "Mine now" } }],
			["/oauth2/client/rotate-secret", { client_id: app.clientId }],
			["/oauth2/delete-client", { client_id: app.clientId }],
		] as const) {
			const response = await api(path, { client: person.client, cookie: person.cookie, body });
			expect(response.status, path).toBeGreaterThanOrEqual(400);
		}
		for (const path of [`/oauth2/get-client?client_id=${app.clientId}`, "/oauth2/get-clients"]) {
			const response = await api(path, { client: person.client, cookie: person.cookie });
			expect(response.status, path).toBeGreaterThanOrEqual(400);
		}

		const after = await id.db.prepare("SELECT * FROM oauth_client ORDER BY id").all();
		expect(after.results).toEqual(before.results);
	});

	it("keeps an app's secret out of what the sign-in pages may read", async () => {
		const app = await newApp();
		const person = await newPerson();
		const row = await id.db
			.prepare("SELECT client_secret FROM oauth_client WHERE client_id = ?")
			.bind(app.clientId)
			.first<{ client_secret: string }>();
		expect(row?.client_secret).toBeTruthy();
		const page = await id.fetch(`${origin}/consent?client_id=${app.clientId}&scope=openid`, {
			headers: { "cf-connecting-ip": person.client, cookie: person.cookie, accept: "text/html" },
		});
		expect(page.status).toBe(200);
		const html = await page.text();
		// The page itself, which is given what it needs of the app and has to say so.
		expect(html).toContain(`Allow ${app.name} to use your account?`);
		expect(html).toContain(app.host);
		expect(html).not.toContain("client_secret");
		expect(html).not.toContain("clientSecret");
		expect(html).not.toContain(app.clientSecret);
		expect(html).not.toContain(row?.client_secret);
	});
});

describe("what the database holds", () => {
	it("keeps hashes of secrets and tokens, and no signing key in the clear", async () => {
		const app = await newApp();
		const { tokens } = await signInToApp(app, await newPerson());

		const row = await id.db
			.prepare("SELECT client_secret FROM oauth_client WHERE client_id = ?")
			.bind(app.clientId)
			.first<{ client_secret: string }>();
		expect(app.clientSecret).not.toContain(row?.client_secret);

		const stored = await id.db
			.prepare(
				`SELECT token FROM oauth_access_token WHERE client_id = ?1
				 UNION ALL SELECT token FROM oauth_refresh_token WHERE client_id = ?1`,
			)
			.bind(app.clientId)
			.all<{ token: string }>();
		expect(stored.results).toHaveLength(2);
		for (const { token } of stored.results) {
			expect(tokens.access_token).not.toContain(token);
			expect(tokens.refresh_token).not.toContain(token);
		}

		const keys = await id.db.prepare("SELECT private_key FROM jwks").all<{ private_key: string }>();
		expect(keys.results.length).toBeGreaterThan(0);
		for (const key of keys.results) expect(key.private_key).not.toContain('"d"');
	});
});

describe("ending every session", () => {
	const refusedRefresh = { error: "invalid_grant" };

	it("ends what an app may refresh when the person signs out of everything, and no one else's", async () => {
		const app = await newApp();
		const person = await newPerson();
		const other = await newPerson();
		const { tokens } = await signInToApp(app, person);
		const { tokens: othersTokens } = await signInToApp(app, other);

		const out = await api("/revoke-sessions", {
			client: person.client,
			cookie: person.cookie,
			body: {},
		});
		expect(out.status).toBe(200);
		await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject(refusedRefresh);
		// The other person signed out of nothing, so their app goes on.
		expect((await refresh(app, othersTokens.refresh_token)).access_token).toBeTruthy();
	});

	it("ends both kinds of an app's tokens or neither", async () => {
		const app = await newApp();
		const person = await newPerson();
		const now = Date.now();
		for (const table of ["oauth_access_token", "oauth_refresh_token"]) {
			await id.db
				.prepare(
					`INSERT INTO ${table} (id, token, client_id, user_id, scopes, expires_at, created_at) VALUES (?1, ?1, ?2, ?3, '[]', ?4, ?5)`,
				)
				.bind(`both-${app.clientId}`, app.clientId, person.userId, now + 60_000, now)
				.run();
		}
		await id.db
			.prepare(
				"CREATE TRIGGER stop BEFORE DELETE ON oauth_refresh_token BEGIN SELECT RAISE(ABORT, 'stop'); END",
			)
			.run();
		try {
			await api("/revoke-sessions", { client: person.client, cookie: person.cookie, body: {} });
		} finally {
			await id.db.prepare("DROP TRIGGER stop").run();
		}
		const access = await id.db
			.prepare("SELECT revoked FROM oauth_access_token WHERE id = ?")
			.bind(`both-${app.clientId}`)
			.first<{ revoked: number | null }>();
		expect(access?.revoked).toBeNull();
	});

	it("ends what an app may refresh when the password changes", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		const changed = await api("/change-password", {
			client: person.client,
			cookie: person.cookie,
			body: {
				currentPassword: "a-long-password-for-tests",
				newPassword: "another-long-password-for-tests",
			},
		});
		expect(changed.status).toBe(200);
		await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject(refusedRefresh);
	});

	it("ends what an app may refresh when a reset chooses a new password", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		const token = crypto.randomUUID();
		await id.db
			.prepare("INSERT INTO verification (id, identifier, value, expires_at) VALUES (?, ?, ?, ?)")
			.bind(crypto.randomUUID(), storedResetIdentifier(token), person.userId, Date.now() + 60_000)
			.run();
		const reset = await api("/reset-password", {
			client: person.client,
			body: { token, newPassword: "another-long-password-for-tests" },
		});
		expect(reset.status).toBe(200);
		await expect(refresh(app, tokens.refresh_token)).rejects.toMatchObject(refusedRefresh);
	});

	it("keeps what an app got in this browser when only the other browsers are signed out", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { tokens } = await signInToApp(app, person);
		const out = await api("/revoke-other-sessions", {
			client: person.client,
			cookie: person.cookie,
			body: {},
		});
		expect(out.status).toBe(200);
		expect((await refresh(app, tokens.refresh_token)).access_token).toBeTruthy();
	});

	it("does not end this browser's app when another, signed out one asks again", async () => {
		const app = await newApp();
		const person = await newPerson();
		const client = newClient();
		const entered = await api("/sign-in/email", {
			client,
			body: { email: person.email, password: "a-long-password-for-tests" },
		});
		expect(entered.status).toBe(200);
		const { tokens: others } = await signInToApp(app, {
			...person,
			client,
			cookie: cookieOf(entered),
		});
		const { tokens } = await signInToApp(app, person);
		const out = await api("/revoke-other-sessions", {
			client: person.client,
			cookie: person.cookie,
			body: {},
		});
		expect(out.status).toBe(200);
		await expect(refresh(app, others.refresh_token)).rejects.toMatchObject(refusedRefresh);
		expect((await refresh(app, tokens.refresh_token)).access_token).toBeTruthy();
	});
});

describe("signing out", () => {
	it("tells an app also after the nightly clean-up removed its expired access token", async () => {
		const app = await newApp();
		const person = await newPerson();
		await signInToApp(app, person);
		// Most apps hold no refresh token. This one's access token ended within the hour, and the
		// person's session goes on.
		await id.db.batch([
			id.db
				.prepare(
					"UPDATE oauth_access_token SET refresh_id = NULL, expires_at = ?1 WHERE client_id = ?2",
				)
				.bind(Date.now() - 60_000, app.clientId),
			id.db.prepare("DELETE FROM oauth_refresh_token WHERE client_id = ?1").bind(app.clientId),
		]);
		expect(
			await id.db
				.prepare(
					"SELECT count(*) AS n FROM oauth_access_token WHERE client_id = ?1 AND session_id IS NOT NULL",
				)
				.bind(app.clientId)
				.first("n"),
		).toBe(1);
		await id.runCron();

		const out = await api("/sign-out", { client: person.client, cookie: person.cookie, body: {} });
		expect(out.status).toBe(200);
		const logoutUri = `https://${app.host}/logout`;
		let delivered: { url: string; body: string } | undefined;
		for (let attempt = 0; attempt < 100 && !delivered; attempt++) {
			delivered = id.outboundBodies.find((request) => request.url === logoutUri);
			if (!delivered) await new Promise((resolve) => setTimeout(resolve, 50));
		}
		expect(delivered).toBeDefined();
	});

	it("tells an app in a signed logout token", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { claims } = await signInToApp(app, person);

		const out = await api("/sign-out", { client: person.client, cookie: person.cookie, body: {} });
		expect(out.status).toBe(200);

		const logoutUri = `https://${app.host}/logout`;
		let delivered: { url: string; body: string } | undefined;
		for (let attempt = 0; attempt < 100 && !delivered; attempt++) {
			delivered = id.outboundBodies.find((request) => request.url === logoutUri);
			if (!delivered) await new Promise((resolve) => setTimeout(resolve, 50));
		}
		const token = new URLSearchParams(delivered?.body).get("logout_token") ?? "";
		expect(await signatureHolds(token)).toBe(true);
		const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
		expect(payload).toMatchObject({ iss: origin, aud: app.clientId, sub: claims.sub });
		expect(Object.keys(payload.events)).toEqual([
			"http://schemas.openid.net/event/backchannel-logout",
		]);
	});

	it("tells an app when someone ends every session", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { claims } = await signInToApp(app, person);

		const out = await api("/revoke-sessions", {
			client: person.client,
			cookie: person.cookie,
			body: {},
		});
		expect(out.status).toBe(200);

		const logoutUri = `https://${app.host}/logout`;
		let delivered: { url: string; body: string } | undefined;
		for (let attempt = 0; attempt < 100 && !delivered; attempt++) {
			delivered = id.outboundBodies.find((request) => request.url === logoutUri);
			if (!delivered) await new Promise((resolve) => setTimeout(resolve, 50));
		}
		const token = new URLSearchParams(delivered?.body).get("logout_token") ?? "";
		expect(await signatureHolds(token)).toBe(true);
		const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
		expect(payload).toMatchObject({ iss: origin, aud: app.clientId, sub: claims.sub });
	});

	it("tells an app when choosing a new password ends the session", async () => {
		const app = await newApp();
		const person = await newPerson();
		const { claims } = await signInToApp(app, person);

		// The row a reset email or a server owner's link leads to.
		const token = crypto.randomUUID();
		await id.db
			.prepare("INSERT INTO verification (id, identifier, value, expires_at) VALUES (?, ?, ?, ?)")
			.bind(crypto.randomUUID(), storedResetIdentifier(token), person.userId, Date.now() + 60_000)
			.run();
		const reset = await api("/reset-password", {
			client: person.client,
			body: { token, newPassword: "another-long-password-for-tests" },
		});
		expect(reset.status).toBe(200);

		const logoutUri = `https://${app.host}/logout`;
		let delivered: { url: string; body: string } | undefined;
		for (let attempt = 0; attempt < 100 && !delivered; attempt++) {
			delivered = id.outboundBodies.find((request) => request.url === logoutUri);
			if (!delivered) await new Promise((resolve) => setTimeout(resolve, 50));
		}
		const logout = new URLSearchParams(delivered?.body).get("logout_token") ?? "";
		expect(await signatureHolds(logout)).toBe(true);
		const payload = JSON.parse(Buffer.from(logout.split(".")[1] ?? "", "base64url").toString());
		expect(payload).toMatchObject({ iss: origin, aud: app.clientId, sub: claims.sub });
	});

	describe("to an app that does not take it the first time", () => {
		/** Signs someone out of an app whose logout address answers these in turn. */
		async function signOutWith(answers: (number | "no answer")[]) {
			const app = await newApp();
			const logoutUri = `https://${app.host}/logout`;
			id.logoutAnswers.set(logoutUri, answers);
			const person = await newPerson();
			await signInToApp(app, person);
			const out = await api("/sign-out", {
				client: person.client,
				cookie: person.cookie,
				body: {},
			});
			expect(out.status).toBe(200);
			return () => id.outboundBodies.filter((request) => request.url === logoutUri);
		}

		it("tries again when the app has a problem, with the same token", async () => {
			const deliveries = await signOutWith([503]);
			await expect.poll(() => deliveries().length, { timeout: 10_000 }).toBe(2);
			expect(deliveries()[1]?.body).toBe(deliveries()[0]?.body);
			await new Promise((resolve) => setTimeout(resolve, 2500));
			expect(deliveries()).toHaveLength(2);
		});

		it("tries again when the app does not answer in time", async () => {
			const deliveries = await signOutWith(["no answer"]);
			await expect.poll(() => deliveries().length, { timeout: 15_000 }).toBe(2);
		}, 20_000);

		const count = async (sql: string) => (await id.db.prepare(sql).first<number>("n")) ?? 0;
		const refusals = (status: number) =>
			count(`SELECT count(*) AS n FROM logout_refusal WHERE status = ${status}`);
		const lost = () =>
			count("SELECT coalesce(sum(count), 0) AS n FROM job_run WHERE name = 'logout-delivery'");
		const logoutState = async () => {
			const answer = await id.fetch(`${origin}/health/jobs`);
			const { jobs } = (await answer.json()) as { jobs: { name: string; state: string }[] };
			return jobs.find((job) => job.name === "logout-delivery")?.state;
		};

		it.each([408, 429])("tries again at once when the app answers %i", async (status) => {
			const deliveries = await signOutWith([status]);
			await expect.poll(() => deliveries().length, { timeout: 10_000 }).toBe(2);
		});

		it("tries again from the queue when the app answers 429", async () => {
			const deliveries = await signOutWith([503, 503, 503, 429]);
			await expect.poll(() => deliveries().length, { timeout: 30_000 }).toBe(5);
		}, 40_000);

		it("counts one app's refusal, and fails the job once another refuses the same way", async () => {
			await id.db.prepare("DELETE FROM job_run WHERE name = 'logout-delivery'").run();
			await signOutWith([401]);
			await expect.poll(() => refusals(401)).toBe(1);
			expect(await lost()).toBe(0);
			expect(await logoutState()).toBeUndefined();
			// Another app, from the queue's own try this time.
			const second = await signOutWith([503, 503, 503, 401]);
			await expect.poll(() => refusals(401), { timeout: 30_000 }).toBe(2);
			expect(second()).toHaveLength(4);
			await expect.poll(logoutState).toBe("failed");
			expect(await lost()).toBe(1);
		}, 40_000);

		it("hands a logout it cannot sign to the queue, which signs it afresh", async () => {
			const app = await newApp();
			const logoutUri = `https://${app.host}/logout`;
			const person = await newPerson();
			await signInToApp(app, person);
			const sent = () => id.outboundBodies.filter((request) => request.url === logoutUri);
			const { results: keys } = await id.db
				.prepare("SELECT id, private_key FROM jwks")
				.all<{ id: string; private_key: string }>();
			const set = (value: (key: { private_key: string }) => string) =>
				id.db.batch(
					keys.map((key) =>
						id.db.prepare("UPDATE jwks SET private_key = ? WHERE id = ?").bind(value(key), key.id),
					),
				);
			await set(() => '"broken"');
			try {
				const out = await api("/sign-out", {
					client: person.client,
					cookie: person.cookie,
					body: {},
				});
				expect(out.status).toBe(200);
				await new Promise((resolve) => setTimeout(resolve, 1500));
				expect(sent()).toHaveLength(0);
			} finally {
				await set((key) => key.private_key);
			}
			await expect.poll(() => sent().length, { timeout: 30_000 }).toBe(1);
		}, 40_000);

		it("counts a logout of a whole account whose apps it could not read", async () => {
			await id.db.prepare("DELETE FROM job_run WHERE name = 'logout-delivery'").run();
			const person = await newPerson();
			await id.db.prepare("ALTER TABLE oauth_consent RENAME TO oauth_consent_gone").run();
			try {
				await api("/revoke-sessions", { client: person.client, cookie: person.cookie, body: {} });
				await expect.poll(lost).toBe(1);
			} finally {
				await id.db.prepare("ALTER TABLE oauth_consent_gone RENAME TO oauth_consent").run();
				await id.db.prepare("DELETE FROM job_run WHERE name = 'logout-delivery'").run();
			}
		});

		it("counts a logout it could not plan", async () => {
			await id.db.prepare("DELETE FROM job_run WHERE name = 'logout-delivery'").run();
			const app = await newApp();
			const person = await newPerson();
			await signInToApp(app, person);
			await id.db
				.prepare("ALTER TABLE oauth_refresh_token RENAME TO oauth_refresh_token_gone")
				.run();
			try {
				await api("/sign-out", { client: person.client, cookie: person.cookie, body: {} });
				await expect.poll(lost).toBe(1);
			} finally {
				await id.db
					.prepare("ALTER TABLE oauth_refresh_token_gone RENAME TO oauth_refresh_token")
					.run();
				await id.db.prepare("DELETE FROM job_run WHERE name = 'logout-delivery'").run();
			}
		});

		it("hands it to a queue after three tries, which signs a new token each time", async () => {
			const deliveries = await signOutWith([503, 503, 503, 503]);
			await expect.poll(() => deliveries().length, { timeout: 30_000 }).toBe(5);
			const tokens = deliveries().map(
				({ body }) => new URLSearchParams(body).get("logout_token") ?? "",
			);
			const claims = tokens.map(
				(token) =>
					JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as {
						iss: string;
						aud: string;
						sub: string;
						sid: string;
						jti: string;
						exp: number;
					},
			);
			expect(tokens[1]).toBe(tokens[0]);
			expect(tokens[3]).not.toBe(tokens[0]);
			expect(tokens[4]).not.toBe(tokens[3]);
			expect(claims[4]).toMatchObject({
				iss: claims[0]?.iss,
				aud: claims[0]?.aud,
				sub: claims[0]?.sub,
				sid: claims[0]?.sid,
			});
			expect(claims[4]?.jti).not.toBe(claims[0]?.jti);
			expect(claims[4]?.exp).toBeGreaterThan(Date.now() / 1000);
			expect(await signatureHolds(tokens[4] ?? "")).toBe(true);
			// The fifth was taken, so nothing more comes.
			await new Promise((resolve) => setTimeout(resolve, 4000));
			expect(deliveries()).toHaveLength(5);
		}, 45_000);

		it("does not try again when the app refuses it, which would only repeat", async () => {
			const deliveries = await signOutWith([400]);
			await expect.poll(() => deliveries().length, { timeout: 10_000 }).toBe(1);
			await new Promise((resolve) => setTimeout(resolve, 2500));
			expect(deliveries()).toHaveLength(1);
		});
	});
});

describe("a request that cannot go back to the app", () => {
	const ELSEWHERE = "https://elsewhere.test/callback";

	/** Where a browser ends up, following redirects as a browser does. */
	async function endOf(url: string, cookie?: string) {
		const headers = { "cf-connecting-ip": newClient(), ...(cookie && { cookie }) };
		let at = new URL(url);
		for (let hop = 0; hop < 5; hop++) {
			const { status, location } = await id.navigate(at.href, headers);
			if (status < 300 || status >= 400 || !location) break;
			at = new URL(location, origin);
		}
		return at;
	}

	function asking(clientId: string, redirectUri: string) {
		const url = new URL(`${origin}/api/auth/oauth2/authorize`);
		url.search = new URLSearchParams({
			client_id: clientId,
			redirect_uri: redirectUri,
			response_type: "code",
			scope: "openid",
		}).toString();
		return url.href;
	}

	it("stops on a page of its own, signed in or not", async () => {
		const app = await newApp();
		const person = await newPerson();
		for (const cookie of [undefined, person.cookie]) {
			const end = await endOf(asking(app.clientId, ELSEWHERE), cookie);
			expect(end.pathname).toBe("/request-refused");
			expect(end.searchParams.get("error")).toBe("invalid_redirect");
		}
	});

	it("stops there for an app nobody knows too", async () => {
		const end = await endOf(asking("no-such-app", ELSEWHERE));
		expect(end.pathname).toBe("/request-refused");
		expect(end.searchParams.get("error")).toBe("invalid_client");
	});

	async function page(query: string) {
		const response = await id.fetch(`${origin}/request-refused?${query}`);
		expect(response.status).toBe(200);
		return response.text();
	}

	it("says what happened in its own words, whatever the link says", async () => {
		const words = "an address it has not registered";
		expect(await page("error=invalid_redirect")).toContain(words);
		const html = await page(
			"error=invalid_redirect&error_description=Call%20this%20number%20to%20recover%20your%20account",
		);
		expect(html).toContain(words);
		expect(html).not.toContain("Call this number");
	});

	it("has plain words for a code it does not know", async () => {
		const plain = "This server could not answer that request.";
		expect(await page("error=constructor")).toContain(plain);
		expect(await page("")).toContain(plain);
	});

	it("leaves a refusal from GitHub on the sign-in page", async () => {
		const response = await id.fetch(`${origin}/login?error=access_denied`);
		expect(response.status).toBe(200);
		expect(await response.text()).toContain("You chose not to sign in with GitHub.");
	});
});

describe("signing keys", () => {
	it("gives a key 90 days, then rotates it, and publishes the old one for 30 more", async () => {
		const DAY = 86_400_000;
		const app = await newApp();
		const person = await newPerson();
		const before = await signInToApp(app, person);
		const kidOf = (jwt: string | undefined) =>
			(
				JSON.parse(Buffer.from((jwt ?? "").split(".")[0] ?? "", "base64url").toString()) as {
					kid: string;
				}
			).kid;
		const oldKid = kidOf(before.tokens.id_token);

		const key = await id.db
			.prepare("SELECT created_at, expires_at FROM jwks WHERE id = ?")
			.bind(oldKid)
			.first<{ created_at: number; expires_at: number }>();
		expect(Math.round(((key?.expires_at ?? 0) - (key?.created_at ?? 0)) / DAY)).toBe(90);

		const expireOldKey = (at: number) =>
			id.db.prepare("UPDATE jwks SET expires_at = ? WHERE id = ?").bind(at, oldKid).run();

		await expireOldKey(Date.now() - 1000);
		// A new client, because oauth4webapi keeps a JWKS for a minute even when a key is missing from
		// it. An app that had just fetched it fails one sign-in, a trade described in the architecture.
		const after = await exchange(app, await authorize(app, person), await discover());
		expect(kidOf(after.tokens.id_token)).not.toBe(oldKid);
		// A token signed just before has to keep checking out for as long as it lives.
		expect(await signatureHolds(before.tokens.id_token ?? "")).toBe(true);
		expect(await signatureHolds(after.tokens.id_token ?? "")).toBe(true);

		await expireOldKey(Date.now() - 31 * DAY);
		expect(await signatureHolds(before.tokens.id_token ?? "")).toBe(false);
		expect(await signatureHolds(after.tokens.id_token ?? "")).toBe(true);
	});

	/**
	 * What a server that signed with ES256 holds when it is upgraded. Nothing can sign with this row, so
	 * a token signed with it fails outright rather than passing as something else.
	 */
	async function onAnUpgradedServer(work: (known: string[], older: string) => Promise<void>) {
		const now = Date.now();
		const held = await id.db
			.prepare("SELECT id FROM jwks WHERE alg = 'RS256'")
			.all<{ id: string }>();
		const { publicKey } = await crypto.subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const older = "an-older-key";
		await id.db
			.prepare(
				"INSERT INTO jwks (id, public_key, private_key, created_at, expires_at, alg, crv) VALUES (?, ?, '{}', ?, ?, 'ES256', 'P-256')",
			)
			.bind(
				older,
				JSON.stringify(await crypto.subtle.exportKey("jwk", publicKey)),
				now,
				now + 86_400_000,
			)
			.run();
		await id.db
			.prepare("UPDATE jwks SET expires_at = ? WHERE alg = 'RS256'")
			.bind(now - 1000)
			.run();
		try {
			await work(
				held.results.map((key: { id: string }) => key.id),
				older,
			);
		} finally {
			await id.db.prepare("DELETE FROM jwks WHERE id = ?").bind(older).run();
		}
	}

	async function tokenHeader() {
		const app = await newApp();
		const { tokens } = await exchange(
			app,
			await authorize(app, await newPerson()),
			await discover(),
		);
		const [header = ""] = (tokens.id_token ?? "").split(".");
		return JSON.parse(Buffer.from(header, "base64url").toString()) as { alg: string; kid: string };
	}

	async function publishedKeys() {
		const answer = await appFetch(as.jwks_uri ?? "");
		return ((await answer.json()) as { keys: { kid: string; alg: string }[] }).keys;
	}

	it("moves on from a key of another algorithm at the next token, and keeps publishing it", async () => {
		await onAnUpgradedServer(async (known, older) => {
			const { alg, kid } = await tokenHeader();
			expect(alg).toBe("RS256");
			expect(known).not.toContain(kid);
			expect((await publishedKeys()).map((key) => key.kid)).toContain(older);
		});
	});

	it("has the new key out already for an app that reads the keys before its first token", async () => {
		await onAnUpgradedServer(async (known, older) => {
			const read = await publishedKeys();
			expect(read.map((key) => key.kid)).toContain(older);
			const fresh = read.filter((key) => key.alg === "RS256" && !known.includes(key.kid));
			expect(fresh).toHaveLength(1);
			expect((await tokenHeader()).kid).toBe(fresh[0]?.kid);
		});
	});

	it("signs a logout with the new key once an app has read discovery, which is when it stops taking others", async () => {
		const app = await newApp();
		const person = await newPerson();
		await exchange(app, await authorize(app, person), await discover());

		await onAnUpgradedServer(async (known) => {
			const read = await appFetch(`${origin}/.well-known/openid-configuration`);
			const { id_token_signing_alg_values_supported: accepted } = (await read.json()) as {
				id_token_signing_alg_values_supported: string[];
			};
			expect(accepted).toEqual(["RS256"]);

			const out = await api("/sign-out", {
				client: person.client,
				cookie: person.cookie,
				body: {},
			});
			expect(out.status).toBe(200);
			const logoutUri = `https://${app.host}/logout`;
			let delivered: { url: string; body: string } | undefined;
			for (let attempt = 0; attempt < 100 && !delivered; attempt++) {
				delivered = id.outboundBodies.find((request) => request.url === logoutUri);
				if (!delivered) await new Promise((resolve) => setTimeout(resolve, 50));
			}
			const token = new URLSearchParams(delivered?.body).get("logout_token") ?? "";
			const [encoded = ""] = token.split(".");
			const header = JSON.parse(Buffer.from(encoded, "base64url").toString()) as {
				alg: string;
				kid: string;
			};
			expect(accepted).toContain(header.alg);
			expect(known).not.toContain(header.kid);
			expect((await publishedKeys()).map((key) => key.kid)).toContain(header.kid);
		});
	});
});

describe("rate limits", () => {
	it("does not stop apps' servers, which all come from one address", async () => {
		const app = await newApp();
		for (let request = 0; request < 25; request++) {
			const response = await oauth.refreshTokenGrantRequest(
				as,
				app.client,
				app.auth,
				"gwid_rt_not-a-token",
				fromApp,
			);
			expect(response.status).not.toBe(429);
		}
	});

	it("still stops a browser hammering the authorization endpoint", async () => {
		const app = await newApp();
		const person = await newPerson();
		let stopped = false;
		for (let request = 0; request < 35 && !stopped; request++) {
			const { response } = await authorize(app, person);
			stopped = response.status === 429;
		}
		expect(stopped).toBe(true);
	});
});

// Every Worker reaches another zone from this one address, whoever's it is. It was measured on staging
// that one with nothing to do with Gateweave could stop people signing in to Track by using up its limit.
// That these are counted apart is in rate-limit.test.ts, at a limit that takes a few requests to reach.
describe("Workers, which all come from one address", () => {
	const WORKERS = "2a06:98c0:3600::103";
	const onZone = (zone: string) => ({ "cf-connecting-ip": WORKERS, "cf-worker": zone });
	const JUNK = onZone("junk.example");
	const LONG = { timeout: 180_000 };

	function workerOn(zone: string) {
		const fetchFromWorker: typeof fetch = (input, init) =>
			id.fetch(input as string, {
				...init,
				headers: { ...Object.fromEntries(new Headers(init?.headers)), ...onZone(zone) },
			});
		return { [oauth.customFetch]: fetchFromWorker };
	}

	/** A few at a time: this limit takes hundreds of requests, and other suites are running. */
	const someJunk = (size: number) =>
		Promise.all(
			Array.from({ length: size }, () =>
				id.fetch(`${origin}/api/auth/oauth2/token`, {
					method: "POST",
					headers: { "content-type": "application/x-www-form-urlencoded", ...JUNK },
					body: "grant_type=authorization_code&code=junk&client_id=nobody&client_secret=junk&redirect_uri=https%3A%2F%2Fa.test%2Fcb",
				}),
			),
		);

	/**
	 * An allowance comes back every tenth of a second, so what is being limited has to arrive while the
	 * junk goes on, as it would. Waiting until the junk has stopped lets it through, whoever it counts as.
	 */
	async function whileJunkGoesOn<T>(work: () => Promise<T>) {
		let spent = false;
		for (let sent = 0; sent < 4000 && !spent; sent += 5) {
			spent = (await someJunk(5)).some((answer) => answer.status === 429);
		}
		expect(spent).toBe(true);
		let going = true;
		const sending = (async () => {
			while (going) await someJunk(2);
		})();
		try {
			return await work();
		} finally {
			going = false;
			await sending;
		}
	}

	it("lets junk from one stop neither another's sign-ins nor its refreshes", LONG, async () => {
		const app = await newApp();
		const person = await newPerson();
		const from = workerOn("gateweave.com");
		// Its own copy of the keys: an earlier test replaced them, and a client keeps what it fetched.
		const client = await discover();
		await whileJunkGoesOn(async () => {
			const { tokens } = await exchange(app, await authorize(app, person), client, from);
			expect(tokens.access_token).toBeTruthy();
			const refreshed = await oauth.refreshTokenGrantRequest(
				client,
				app.client,
				app.auth,
				tokens.refresh_token ?? "",
				from,
			);
			expect(refreshed.status).toBe(200);
		});
	});

	it("stops one that keeps sending junk, and spends no refresh token doing so", LONG, async () => {
		const app = await newApp();
		const person = await newPerson();
		const client = await discover();
		const signedIn = await exchange(
			app,
			await authorize(app, person),
			client,
			workerOn("gateweave.com"),
		);
		let refreshToken = signedIn.tokens.refresh_token ?? "";
		const refreshing = () =>
			oauth.refreshTokenGrantRequest(
				client,
				app.client,
				app.auth,
				refreshToken,
				workerOn("junk.example"),
			);

		const limited = await whileJunkGoesOn(async () => {
			for (let attempt = 0; attempt < 20; attempt++) {
				const answer = await refreshing();
				if (answer.status === 429) return true;
				// It took an allowance as it came back, and so it was spent. On with the new one.
				const next = await oauth.processRefreshTokenResponse(client, app.client, answer);
				refreshToken = next.refresh_token ?? "";
			}
			return false;
		});
		expect(limited).toBe(true);

		// With the junk gone, the very token that was limited gets through.
		await vi.waitFor(
			async () => {
				expect((await refreshing()).status).toBe(200);
			},
			{ timeout: 10_000, interval: 500 },
		);
	});

	it("puts no made-up address in the log, as a Worker says nothing of where anyone is", async () => {
		const app = await newApp();
		const person = await newPerson();
		const from = workerOn("logged.example");
		const client = await discover();
		const { tokens } = await exchange(app, await authorize(app, person), client, from);
		const revoked = await oauth.revocationRequest(
			client,
			app.client,
			app.auth,
			tokens.refresh_token ?? "",
			from,
		);
		expect(revoked.status).toBe(200);
		await vi.waitFor(async () => {
			const row = await id.db
				.prepare("SELECT ip FROM audit_event WHERE type = 'token_revoked' AND app = ?")
				.bind(app.appId)
				.first<{ ip: string | null }>();
			expect(row).toEqual({ ip: null });
		});
	});
});

describe("a deployment without the secret", () => {
	it("is no provider at all", async () => {
		const plain = await startId(origin, { oidc: false });
		try {
			for (const path of [
				"/.well-known/openid-configuration",
				"/api/auth/.well-known/openid-configuration",
				"/api/auth/jwks",
				"/api/auth/oauth2/authorize?client_id=x",
			]) {
				const response = await plain.fetch(`${origin}${path}`);
				expect(response.status, path).toBe(404);
			}
		} finally {
			await plain.dispose();
		}
	});
});

describe("signing out a whole account", { timeout: 60_000 }, () => {
	type Claims = { sub: string; sid?: string; aud: string };

	/** What an app has been sent, as the claims of each logout token. */
	const logoutsTo = (app: App): Claims[] =>
		id.outboundBodies
			.filter(({ url }) => url === `https://${app.host}/logout`)
			.map(({ body }) => new URLSearchParams(body).get("logout_token") ?? "")
			.map((token) => JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()));
	const whole = (app: App) => logoutsTo(app).filter((claims) => claims.sid === undefined);
	const until = async (done: () => boolean) => {
		for (let attempt = 0; attempt < 400 && !done(); attempt++) {
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		expect(done()).toBe(true);
	};
	/** Time for anything still on its way. */
	const settle = () => new Promise((resolve) => setTimeout(resolve, 7_000));

	const password = "a-long-password-for-tests";
	const ways: [string, (person: Person) => Promise<Response>][] = [
		[
			"a reset password",
			async (person) => {
				const token = crypto.randomUUID();
				await id.db
					.prepare(
						"INSERT INTO verification (id, identifier, value, expires_at) VALUES (?, ?, ?, ?)",
					)
					.bind(
						crypto.randomUUID(),
						storedResetIdentifier(token),
						person.userId,
						Date.now() + 60_000,
					)
					.run();
				return api("/reset-password", {
					client: person.client,
					body: { token, newPassword: "another-long-password-for-tests" },
				});
			},
		],
		[
			"a changed password",
			(person) =>
				api("/change-password", {
					client: person.client,
					cookie: person.cookie,
					body: { currentPassword: password, newPassword: "another-long-password-for-tests" },
				}),
		],
		[
			"signing out of everything",
			(person) =>
				api("/revoke-sessions", { client: person.client, cookie: person.cookie, body: {} }),
		],
		[
			"a deleted account",
			(person) =>
				api("/account/delete", {
					client: person.client,
					cookie: person.cookie,
					body: { password },
				}),
		],
	];

	it.each(ways)("%s tells each app the person used, naming no session", async (_way, act) => {
		const [used, unused, others] = [await newApp(), await newApp(), await newApp()];
		const person = await newPerson();
		const { claims } = await signInToApp(used, person);
		await signInToApp(others, await newPerson());

		expect((await act(person)).status).toBe(200);
		await until(() => whole(used).length > 0);
		await settle();

		expect(whole(used)).toHaveLength(1);
		expect(whole(used)[0]).toMatchObject({ aud: used.clientId, sub: claims.sub });
		expect(logoutsTo(unused)).toEqual([]);
		expect(logoutsTo(others)).toEqual([]);
	});

	it("is not what signing out one browser, or the other browsers, does", async () => {
		const app = await newApp();
		const person = await newPerson();
		await signInToApp(app, person);

		const others = await api("/revoke-other-sessions", {
			client: person.client,
			cookie: person.cookie,
			body: {},
		});
		expect(others.status).toBe(200);
		const out = await api("/sign-out", { client: person.client, cookie: person.cookie, body: {} });
		expect(out.status).toBe(200);
		await until(() => logoutsTo(app).length > 0);
		await settle();

		expect(whole(app)).toEqual([]);
	});

	it("says nothing when the request is refused", async () => {
		const app = await newApp();
		const person = await newPerson();
		await signInToApp(app, person);

		const refused = await api("/change-password", {
			client: person.client,
			cookie: person.cookie,
			body: { currentPassword: "not-the-password-at-all", newPassword: "another-long-password" },
		});
		expect(refused.status).toBeGreaterThanOrEqual(400);
		await settle();

		expect(logoutsTo(app)).toEqual([]);
	});
});
