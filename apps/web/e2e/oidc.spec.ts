import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as oauth from "oauth4webapi";
import { GIVE_BACK_AFTER, STILL_HERE_AFTER } from "../src/lib/sign-in-latch";
import {
	addAuthenticator,
	addPasskey,
	holdUntilLetGo,
	passkeyAnswersSent,
	passkeyCeremonyAsked,
	passkeySignIn,
	signOut,
	signUpWithoutAPassword,
	watchOffers,
	withoutTheOfferInTheEmailField,
} from "./authenticator";
import { APP, PERSON, SLOW_STATE, VERY_SLOW_STATE } from "./fixtures";
import { clientAddressFor, codeSentSince, TURNSTILE_TEST_TOKEN, watch } from "./helpers";
import { E2E_PORT } from "./ports";

// Signing in to an app, with a real OIDC client library for the app's server and real pages for
// everything between. `test/oidc.test.ts` covers the rules. This covers what only a browser shows: that
// the redirects are real, that the signed query survives the router and every page, and that nothing
// the pages do is against their policy.

const ISSUER = new URL(`http://localhost:${E2E_PORT}`);
const PASSWORD = "a-long-password-for-tests";
const SCOPE = "openid profile email offline_access";

const registered = JSON.parse(
	readFileSync(resolve(import.meta.dirname, "../.wrangler/e2e-state/apps.json"), "utf8"),
) as Record<"normal" | "refusing", { clientId: string; clientSecret: string }>;

/** The address is http, which a client library refuses unless told this is on purpose. */
const onThisMachine = { [oauth.allowInsecureRequests]: true };

let clients = 0;

test.beforeEach(async ({ context }, testInfo) => {
	// Three sign-ins in ten seconds is all one address gets, and tests run side by side.
	await clientAddressFor(context, `203.0.${testInfo.workerIndex + 1}.${++clients}`);
});

async function server() {
	const response = await oauth.discoveryRequest(ISSUER, { algorithm: "oidc", ...onThisMachine });
	return oauth.processDiscoveryResponse(ISSUER, response);
}

/** Sends the browser to ID the way an app would, and remembers what its server has to check. */
async function goToSignIn(
	page: Page,
	params: Record<string, string> = {},
	app: "normal" | "refusing" = "normal",
) {
	const as = await server();
	const state = params.state ?? oauth.generateRandomState();
	const nonce = oauth.generateRandomNonce();
	const verifier = oauth.generateRandomCodeVerifier();
	const url = new URL(as.authorization_endpoint ?? "");
	url.search = new URLSearchParams({
		client_id: registered[app].clientId,
		redirect_uri: APP.redirectUri,
		response_type: "code",
		scope: SCOPE,
		nonce,
		code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
		code_challenge_method: "S256",
		...params,
		state,
	}).toString();
	await page.goto(url.href, { waitUntil: "networkidle" });
	return { as, state, nonce, verifier, url };
}

type SignIn = Awaited<ReturnType<typeof goToSignIn>>;

async function expectBackAtTheApp(page: Page) {
	await expect(page.getByRole("heading", { name: "Back at the app" })).toBeVisible();
	await expect(page.locator("#cf-connecting-ip")).toHaveText("absent");
}

/** What an app's server does with where the browser came back: every check there is. */
async function finish(page: Page, { as, state, nonce, verifier }: SignIn) {
	await expectBackAtTheApp(page);
	const { clientId, clientSecret } = registered.normal;
	const client = { client_id: clientId };
	const params = oauth.validateAuthResponse(as, client, new URL(page.url()), state);
	const response = await oauth.authorizationCodeGrantRequest(
		as,
		client,
		oauth.ClientSecretBasic(clientSecret),
		params,
		APP.redirectUri,
		verifier,
		onThisMachine,
	);
	const tokens = await oauth.processAuthorizationCodeResponse(as, client, response, {
		expectedNonce: nonce,
		requireIdToken: true,
	});
	const claims = oauth.getValidatedIdTokenClaims(tokens);
	if (!claims) throw new Error("No ID token");
	return claims;
}

async function fillSignInForm(page: Page) {
	// The sign-up page has an email field too, which a test arriving from it would fill instead.
	await expect(page.getByRole("heading", { name: "Sign in to Gateweave ID" })).toBeVisible();
	await page.getByLabel("Email").fill(PERSON.email);
	await page.getByLabel("Password").fill(PERSON.password);
	await page.getByRole("button", { name: "Sign in" }).click();
}

/** Signs in on the way to the app, which leaves the browser with a session. */
async function signInToTheApp(page: Page) {
	const flow = await goToSignIn(page);
	await fillSignInForm(page);
	await expectBackAtTheApp(page);
	return flow;
}

test("someone new makes an account on the way to the app", async ({ page }) => {
	const problems = await watch(page);
	const email = `new-person-${Date.now()}@example.com`;
	const flow = await goToSignIn(page);
	await expect(page).toHaveURL(/\/login\?/);

	await page.getByRole("link", { name: "Create an account" }).click();
	const since = Date.now() - 1000;
	await page.getByLabel("Name").fill("Ada Lovelace");
	await page.getByLabel("Email").fill(email);
	await page.getByRole("button", { name: "Send me a code" }).click();
	await expect(page.getByRole("heading", { name: "Enter the code" })).toBeVisible();

	await page.getByLabel("Code").fill(await codeSentSince(since, email));
	await page.getByRole("button", { name: "Create account" }).click();

	// The app hears nothing until they have something to sign in with next time.
	await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
	await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
	await page.getByLabel("Repeat it").fill(PASSWORD);
	await page.getByRole("button", { name: "Continue" }).click();

	const claims = await finish(page, flow);
	expect(claims.email).toBe(email);
	expect(claims.name).toBe("Ada Lovelace");
	expect(problems).toEqual([]);
});

/**
 * Holds back the document the provider's answer sent the browser to. The auth client has already
 * set off for it, so a page that went on to navigate by itself would have the time to do so here.
 */
async function holdBack(page: Page, url: string | RegExp) {
	await page.route(url, async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 1500));
		await route.continue();
	});
}

/** Every address the page shows from now on, including ones the router moves it to. */
function addressesOf(page: Page) {
	const addresses: URL[] = [];
	page.on("framenavigated", (frame) => {
		if (frame === page.mainFrame()) addresses.push(new URL(frame.url()));
	});
	return addresses;
}

test("signing in leaves the way to the provider's answer alone", async ({ page }) => {
	await holdBack(page, `${APP.redirectUri}*`);
	const addresses = addressesOf(page);

	await goToSignIn(page);
	await fillSignInForm(page);
	await expectBackAtTheApp(page);

	expect(addresses.map((address) => address.pathname)).not.toContain("/account");
});

test("someone who stopped the browser on its way to the app is told, and can load the page again", async ({
	page,
}) => {
	const problems = await watch(page);
	// The page's own timers run on a clock the test moves on, so its waits pass at once.
	await page.clock.install();
	// An answer with no page in it leaves the browser where it was, as pressing Stop does.
	await page.route(`${APP.redirectUri}*`, (route) => route.fulfill({ status: 204 }));
	await goToSignIn(page);
	await fillSignInForm(page);
	const progress = page.getByRole("status");
	const buttons = ["Continue with GitHub", "Sign in"].map((name) =>
		page.getByRole("button", { name, exact: true }),
	);

	await expect(progress).toHaveText("Taking you there…");
	await page.clock.fastForward(STILL_HERE_AFTER);
	await expect(progress).toContainText("Still here? Reload the page to try again.");
	// They are signed in and the app may have its code, so another sign-in from this page would be
	// the second for one request. It stays taken for as long as it shows, well past the time a page
	// that nothing came of is given back. Giving back asks the server first, so the page is given
	// real time to have done so as well.
	await page.clock.fastForward(GIVE_BACK_AFTER);
	await page.waitForTimeout(2_000);
	for (const button of buttons) await expect(button).toBeDisabled();

	await page.getByRole("button", { name: "Reload" }).click();

	await expect(progress).toHaveCount(0);
	for (const button of buttons) await expect(button).toBeEnabled();
	expect(problems).toEqual([]);
});

test("signing up leaves the way to the provider's answer alone", async ({ page }) => {
	const email = `held-back-${Date.now()}@example.com`;
	await holdBack(page, /\/welcome\?/);
	const addresses = addressesOf(page);

	await goToSignIn(page);
	await page.getByRole("link", { name: "Create an account" }).click();
	const since = Date.now() - 1000;
	await page.getByLabel("Name").fill("Grace Hopper");
	await page.getByLabel("Email").fill(email);
	await page.getByRole("button", { name: "Send me a code" }).click();
	await expect(page.getByRole("heading", { name: "Enter the code" })).toBeVisible();
	await page.getByLabel("Code").fill(await codeSentSince(since, email));
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();

	// The app's signed request is still in the address, on every step to this one.
	const welcome = addresses.filter((address) => address.pathname === "/welcome");
	expect(welcome.length).toBeGreaterThan(0);
	for (const address of welcome) expect(address.searchParams.has("sig")).toBe(true);
});

test("someone with an account signs in, and the request arrives as it left", async ({ page }) => {
	const problems = await watch(page);
	// Reads as a number, a boolean and JSON, none of which the signature would forgive.
	for (const state of ["1e5", "true", '{"a":1}']) {
		await page.context().clearCookies();
		const flow = await goToSignIn(page, { state });
		await expect(page).toHaveURL(/\/login\?/);
		await fillSignInForm(page);

		const claims = await finish(page, flow);
		expect(claims.email).toBe(PERSON.email);
		expect(new URL(page.url()).searchParams.get("state")).toBe(state);
	}
	expect(problems).toEqual([]);
});

test("someone signed in passes straight through", async ({ page }) => {
	await signInToTheApp(page);
	const flow = await goToSignIn(page);
	const claims = await finish(page, flow);
	expect(claims.email).toBe(PERSON.email);
});

test("an app asking to see nothing hears that nobody is signed in", async ({ page }) => {
	await goToSignIn(page, { prompt: "none" });
	await expectBackAtTheApp(page);
	expect(new URL(page.url()).searchParams.get("error")).toBe("login_required");
});

test("a request naming an address the app has not registered stops here, and says so", async ({
	page,
}) => {
	const problems = await watch(page);
	const elsewhere = { redirect_uri: "https://elsewhere.test/callback" };
	await goToSignIn(page, elsewhere);
	await expect(page).toHaveURL(/\/request-refused\?/);
	await expect(page.getByRole("heading", { name: "This request was refused" })).toBeVisible();
	await expect(page.getByText("an address it has not registered")).toBeVisible();

	// Signed in, the sign-in page would have sent them on to their account without a word.
	await signInToTheApp(page);
	await goToSignIn(page, elsewhere);
	await expect(page).toHaveURL(/\/request-refused\?/);
	await expect(page.getByText("an address it has not registered")).toBeVisible();
	expect(problems).toEqual([]);
});

test("an app can ask someone signed in to sign in again", async ({ page }) => {
	const problems = await watch(page);
	await signInToTheApp(page);

	const flow = await goToSignIn(page, { prompt: "login" });
	await expect(page).toHaveURL(/\/login\?/);
	await fillSignInForm(page);

	const claims = await finish(page, flow);
	expect(claims.email).toBe(PERSON.email);
	expect(problems).toEqual([]);
});

test("an app can ask for an account to be made, and an existing one will do", async ({ page }) => {
	const problems = await watch(page);
	const flow = await goToSignIn(page, { prompt: "create" });
	await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();

	await page.getByRole("link", { name: "Sign in" }).click();
	await fillSignInForm(page);

	const claims = await finish(page, flow);
	expect(claims.email).toBe(PERSON.email);
	expect(problems).toEqual([]);
});

test.describe("asking whether an app may", () => {
	test("allowing takes someone on to the app", async ({ page }) => {
		const problems = await watch(page);
		await signInToTheApp(page);

		const flow = await goToSignIn(page, { prompt: "consent" });
		await expect(
			page.getByRole("heading", { name: `Allow ${APP.name} to use your account?` }),
		).toBeVisible();
		await expect(page.getByText("See your email address")).toBeVisible();
		await expect(page.getByText(new URL(APP.redirectUri).host)).toBeVisible();
		await page.getByRole("button", { name: "Allow" }).click();

		const claims = await finish(page, flow);
		expect(claims.email).toBe(PERSON.email);
		expect(problems).toEqual([]);
	});

	test("denying tells the app so, and gives it no code", async ({ page }) => {
		const problems = await watch(page);
		await signInToTheApp(page);

		const { state } = await goToSignIn(page, { prompt: "consent" });
		await page.getByRole("button", { name: "Deny" }).click();

		await expectBackAtTheApp(page);
		const answer = new URL(page.url()).searchParams;
		expect(answer.get("error")).toBe("access_denied");
		expect(answer.get("state")).toBe(state);
		expect(answer.has("code")).toBe(false);
		expect(problems).toEqual([]);
	});
});

test.describe("signing in with a passkey on the way to an app", () => {
	/** Someone with nothing but a passkey, signed in with it. */
	async function personWithAPasskey(page: Page) {
		const authenticator = await addAuthenticator(page);
		const email = await signUpWithoutAPassword(page);
		await page.goto("/account", { waitUntil: "networkidle" });
		await addPasskey(page);
		return { email, authenticator };
	}

	test("carries on to the app", async ({ page }) => {
		const problems = await watch(page);
		await withoutTheOfferInTheEmailField(page);
		const { email } = await personWithAPasskey(page);
		await signOut(page);

		const flow = await goToSignIn(page);
		await expect(page).toHaveURL(/\/login\?/);
		await page.getByRole("button", { name: "Use a passkey" }).click();

		const claims = await finish(page, flow);
		expect(claims.email).toBe(email);
		expect(problems).toEqual([]);
	});

	test("leaves the way to the provider's answer alone", async ({ page }) => {
		await withoutTheOfferInTheEmailField(page);
		await personWithAPasskey(page);
		await signOut(page);
		await holdBack(page, `${APP.redirectUri}*`);
		const addresses = addressesOf(page);

		await goToSignIn(page);
		await page.getByRole("button", { name: "Use a passkey" }).click();
		await expectBackAtTheApp(page);

		expect(addresses.map((address) => address.pathname)).not.toContain("/account");
	});

	test("carries on to the app from the browser's offer in the email field", async ({ page }) => {
		const problems = await watch(page);
		const { email, authenticator } = await personWithAPasskey(page);
		// So that signing out stays signed out. It goes on waiting for the offer that page made.
		await authenticator.setAnswering(false);
		await signOut(page);
		await authenticator.setAnswering(true);

		const signedIn = passkeySignIn(page);
		const flow = await goToSignIn(page);
		await signedIn;

		const claims = await finish(page, flow);
		expect(claims.email).toBe(email);
		expect(problems).toEqual([]);
	});

	// One sign-in per page. Signing in with GitHub is redirects all the way to the app, so the sign-in
	// page shows until the app answers, and its offer in the email field used to wait that long too.
	// Answered in that time, it signed the person in a second time: the provider gave a second code
	// for the same request, and the page set off for the app again, which cancelled the first return
	// after the app had used up its state. These tests cannot use GitHub itself, since ID's server
	// asks it who came back, so GitHub's part is played by a redirect to what ID's answer to GitHub
	// ends in: the app's request again, for someone signed in by now, which the provider answers
	// with a code. The person is signed in from the start, and the app asks them to sign in again.
	// The app takes its time to answer, which is when the sign-in page is still there to do harm.
	//
	// What the passkey does has to happen in that time, after the button is pressed, and a browser's
	// tools cannot reach into a page that is leaving. So each test's page keeps one request to itself
	// until a button is pressed and sends it then, and the test holds it from there until the browser
	// is on its way back to the app. (Held from the start, the page would never be done loading.)
	async function leavingWithGitHub(page: Page) {
		const { email, authenticator } = await personWithAPasskey(page);
		await page.addInitScript(() => {
			Reflect.set(
				window,
				"aButtonIsPressed",
				new Promise<void>((resolve) => {
					const listen = (event: Event) => {
						if (event.target instanceof Element && event.target.closest("button")) resolve();
					};
					document.addEventListener("click", listen, true);
				}),
			);
		});
		let comeBackTo = "";
		await page.route("https://github.com/**", (route) =>
			route.fulfill({ status: 302, headers: { location: comeBackTo } }),
		);
		const returns: string[] = [];
		page.on("request", (request) => {
			if (request.url().startsWith(APP.redirectUri)) returns.push(request.url());
		});
		const sent = passkeyAnswersSent(page);
		return {
			email,
			authenticator,
			/** Every time the browser set off for the app with an answer. */
			returns,
			sent,
			goToSignIn: () =>
				goToSignIn(page, {
					prompt: "login",
					state: `${SLOW_STATE}${oauth.generateRandomState()}`,
				}),
			/** Presses the button, and waits until the browser is on its way back to the app. */
			async press(flow: SignIn) {
				const request = new URL(flow.url);
				request.searchParams.delete("prompt");
				comeBackTo = request.href;
				await page.getByRole("button", { name: "Continue with GitHub" }).click();
				await expect.poll(() => returns.length).toBe(1);
			},
		};
	}

	test("does not answer the offer in the email field once GitHub has been pressed", async ({
		page,
	}) => {
		const problems = await watch(page);
		const offers = await watchOffers(page);
		const github = await leavingWithGitHub(page);
		// The authenticator answers the moment it is asked, and cannot be made to answer a request it
		// has left waiting. A person chooses from the list when they like, so the page hears the
		// answer only when the test says they have chosen. An offer the page has ended by then is
		// over, as a browser's is: nobody hears its answer.
		await page.addInitScript(() => {
			const ask = navigator.credentials.get.bind(navigator.credentials);
			navigator.credentials.get = async (options) => {
				const answer = ask(options);
				const signal = options?.signal;
				if (options?.mediation !== "conditional" || !signal) return answer;
				answer.catch(() => {});
				const ended = new Promise<never>((_, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason));
				});
				const chosen = (Reflect.get(window, "aButtonIsPressed") as Promise<void>).then(() =>
					fetch("/the-person-chooses-a-passkey"),
				);
				await Promise.race([chosen, ended]);
				return answer;
			};
		});
		const choice = await holdUntilLetGo(page, "**/the-person-chooses-a-passkey");
		const flow = await github.goToSignIn();
		await expect(page).toHaveURL(/\/login\?/);
		await expect.poll(offers.waiting).toBe(true);

		await github.press(flow);
		// Now they choose the passkey, with the app still to answer.
		await expect.poll(() => choice.seen.length).toBeGreaterThan(0);
		choice.letGo();

		const claims = await finish(page, flow);
		expect(claims.email).toBe(github.email);
		expect({ answers: github.sent.length, returns: github.returns.length }).toEqual({
			answers: 0,
			returns: 1,
		});
		expect(problems).toEqual([]);
	});

	test("does not answer an offer that only got going after GitHub was pressed", async ({
		page,
	}) => {
		const problems = await watch(page);
		const github = await leavingWithGitHub(page);
		// The offer starts with a request for its options, and until they arrive there is nothing to
		// end. Here they arrive after the button is pressed, and the authenticator answers at once.
		await page.addInitScript(() => {
			const send = window.fetch.bind(window);
			window.fetch = async (input, init) => {
				const url = input instanceof Request ? input.url : String(input);
				if (url.includes("/passkey/generate-authenticate-options")) {
					await (Reflect.get(window, "aButtonIsPressed") as Promise<void>);
				}
				return send(input, init);
			};
		});
		const options = await holdUntilLetGo(page, "**/api/auth/passkey/generate-authenticate-options");
		const flow = await github.goToSignIn();
		await expect(page).toHaveURL(/\/login\?/);

		await github.press(flow);
		await expect.poll(() => options.seen.length).toBeGreaterThan(0);
		const offered = passkeyCeremonyAsked(page);
		options.letGo();
		await offered;

		const claims = await finish(page, flow);
		expect(claims.email).toBe(github.email);
		expect({ answers: github.sent.length, returns: github.returns.length }).toEqual({
			answers: 0,
			returns: 1,
		});
		expect(problems).toEqual([]);
	});

	// A page that is still showing long after it left gives itself back, but only where nothing came
	// of the attempt. Here GitHub's part is played in full: its answer reaches ID, which signs the
	// person in (the test does, with their password, as ID's server would after asking GitHub) and
	// sends the browser on to the app with a code. The app takes twenty seconds over it, so the page
	// is still there when it asks itself what happened. Given back then, its new offer in the email
	// field would be answered, and the app would get a second code for a state it has used up.
	test("is not given back to a passkey while GitHub's answer is with a slow app", async ({
		page,
	}) => {
		const problems = await watch(page);
		// The page's own timers run on a clock the test moves on, so its wait passes at once.
		await page.clock.install();
		const authenticator = await addAuthenticator(page);
		const email = await signUpWithoutAPassword(page);
		await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
		await page.getByLabel("Repeat it").fill(PASSWORD);
		await page.getByRole("button", { name: "Continue" }).click();
		await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
		await addPasskey(page);
		// So that signing out stays signed out, and the first offer of the sign-in page waits.
		await authenticator.setAnswering(false);
		await signOut(page);
		const returns: string[] = [];
		page.on("request", (request) => {
			if (request.url().startsWith(APP.redirectUri)) returns.push(request.url());
		});
		const sent = passkeyAnswersSent(page);
		let comeBackTo = "";
		await page.route("https://github.com/**", async (route) => {
			// This API request stands in for GitHub's server-side answer; the browser sign-in
			// paths themselves still go through the real always-pass widget.
			const signedIn = await page.context().request.post("/api/auth/sign-in/email", {
				data: { email, password: PASSWORD },
				headers: { origin: ISSUER.origin, "x-captcha-response": TURNSTILE_TEST_TOKEN },
			});
			expect(signedIn.ok()).toBe(true);
			await route.fulfill({ status: 302, headers: { location: comeBackTo } });
		});
		const flow = await goToSignIn(page, {
			state: `${VERY_SLOW_STATE}${oauth.generateRandomState()}`,
		});
		await expect(page).toHaveURL(/\/login\?/);
		comeBackTo = flow.url.href;

		await page.getByRole("button", { name: "Continue with GitHub" }).click();
		await expect.poll(() => returns.length).toBe(1);
		// Any offer the page makes from here on is answered at once.
		await authenticator.setAnswering(true);
		// The page asks itself what came of the attempt while the app still has the code.
		await page.clock.fastForward(GIVE_BACK_AFTER);

		await expect(page.getByRole("heading", { name: "Back at the app" })).toBeVisible({
			timeout: 30_000,
		});
		const claims = await finish(page, flow);
		expect(claims.email).toBe(email);
		expect({ answers: sent.length, returns: returns.length }).toEqual({ answers: 0, returns: 1 });
		expect(problems).toEqual([]);
	});

	test("is given back when GitHub never answered, and then one sign-in reaches the app", async ({
		page,
	}) => {
		const problems = await watch(page);
		// The page's own timers run on a clock the test moves on, so its wait passes at once.
		await page.clock.install();
		const { email, authenticator } = await personWithAPasskey(page);
		await authenticator.setAnswering(false);
		await signOut(page);
		// Whether GitHub had answered, each time the browser set off for the app.
		const returns: boolean[] = [];
		let gitHubHasAnswered = false;
		let returned = () => {};
		const browserReturned = new Promise<void>((resolve) => {
			returned = resolve;
		});
		page.on("request", (request) => {
			if (!request.url().startsWith(APP.redirectUri)) return;
			returns.push(gitHubHasAnswered);
			returned();
		});
		const sent = passkeyAnswersSent(page);
		// GitHub answers only once the browser has given up on it, which is after the page waited, and
		// has since set off for the app another way. Its answer then is the app's request again, which
		// would end in a second code if the browser were still to follow it.
		let comeBackTo = "";
		let answered = () => {};
		const gitHubAnswered = new Promise<void>((resolve) => {
			answered = resolve;
		});
		// Whether the browser gave up on GitHub, which is what leaves its answer with nowhere to go.
		let gaveUpOnGitHub = false;
		let givenUp = () => {};
		const browserGaveUp = new Promise<void>((resolve) => {
			givenUp = resolve;
		});
		page.on("requestfailed", (request) => {
			if (!request.url().startsWith("https://github.com/")) return;
			gaveUpOnGitHub = true;
			givenUp();
		});
		await page.route("https://github.com/**", async (route) => {
			// Twenty seconds at most, as before: a page that never gives up still gets an answer.
			await Promise.race([
				Promise.all([browserGaveUp, browserReturned]),
				new Promise((resolve) => setTimeout(resolve, 20_000)),
			]);
			gitHubHasAnswered = true;
			// The page stopped the browser on its way here, so there is nobody to answer.
			await route.fulfill({ status: 302, headers: { location: comeBackTo } }).catch(() => {
				gaveUpOnGitHub = true;
			});
			answered();
		});
		const flow = await goToSignIn(page);
		await expect(page).toHaveURL(/\/login\?/);
		comeBackTo = flow.url.href;

		await page.getByRole("button", { name: "Continue with GitHub" }).click();
		// The offer the page makes once it has given itself back is answered at once.
		await authenticator.setAnswering(true);
		await page.clock.fastForward(GIVE_BACK_AFTER);

		await expect(page.getByRole("heading", { name: "Back at the app" })).toBeVisible({
			timeout: 30_000,
		});
		const claims = await finish(page, flow);
		expect(claims.email).toBe(email);
		await gitHubAnswered;
		// GitHub's answer came to a browser that was no longer waiting for it, so nothing follows it.
		expect(gaveUpOnGitHub).toBe(true);
		// One, and it left while GitHub was still thinking: the page had given itself back.
		expect({ answers: sent.length, returns }).toEqual({ answers: 1, returns: [false] });
		expect(problems).toEqual([]);
	});

	test("asks for no password when the app asked to see an account made", async ({ page }) => {
		const problems = await watch(page);
		await withoutTheOfferInTheEmailField(page);
		const { email } = await personWithAPasskey(page);

		const flow = await goToSignIn(page, { prompt: "create" });

		const claims = await finish(page, flow);
		expect(claims.email).toBe(email);
		expect(problems).toEqual([]);
	});

	test("does not get past an app that refuses them", async ({ page }) => {
		const problems = await watch(page);
		await withoutTheOfferInTheEmailField(page);
		await personWithAPasskey(page);
		await signOut(page);

		await goToSignIn(page, {}, "refusing");
		await expect(page).toHaveURL(/\/login\?/);
		await page.getByRole("button", { name: "Use a passkey" }).click();

		await expect(page.getByRole("heading", { name: "You do not have access" })).toBeVisible();
		await expect(page).toHaveURL(/\/no-access\?/);
		expect(new URL(page.url()).searchParams.has("code")).toBe(false);
		expect(problems).toEqual([]);
	});
});

test.describe("someone the app refuses", () => {
	async function refused(page: Page) {
		await goToSignIn(page, {}, "refusing");
		await expect(page).toHaveURL(/\/login\?/);
		await fillSignInForm(page);
		await expect(page.getByRole("heading", { name: "You do not have access" })).toBeVisible();
		await expect(page).toHaveURL(/\/no-access\?/);
	}

	test("is told so, and the app gets no code", async ({ page }) => {
		const problems = await watch(page);
		await refused(page);
		await expect(page.getByText(PERSON.email)).toBeVisible();
		expect(new URL(page.url()).searchParams.has("code")).toBe(false);
		expect(problems).toEqual([]);
	});

	test("can go back, and the app hears that nobody signed in", async ({ page }) => {
		await refused(page);
		await page.getByRole("button", { name: `Back to ${new URL(APP.redirectUri).host}` }).click();

		await expectBackAtTheApp(page);
		const answer = new URL(page.url()).searchParams;
		expect(answer.get("error")).toBe("access_denied");
		expect(answer.has("code")).toBe(false);
	});

	test("can use another account, which starts over signed out", async ({ page }) => {
		const problems = await watch(page);
		await refused(page);
		await page.getByRole("button", { name: "Use another account" }).click();

		await expect(page.getByRole("heading", { name: "Sign in to Gateweave ID" })).toBeVisible();
		await expect(page).toHaveURL(/\/login\?.*sig=/);
		const signedIn = await page.request.get("/api/auth/get-session");
		expect(await signedIn.json()).toBeNull();
		expect(problems).toEqual([]);
	});
});

test("a page whose signature no longer holds offers a way to start again", async ({ page }) => {
	const problems = await watch(page);
	const flow = await goToSignIn(page);

	// Tampering is what a page open too long looks like to the provider, without waiting ten minutes.
	const stale = new URL(page.url());
	stale.searchParams.set("exp", "1");
	await page.goto(stale.href, { waitUntil: "networkidle" });
	await fillSignInForm(page);
	await expect(page.getByRole("alert")).toContainText("open too long");

	await page.getByRole("link", { name: "Start again" }).click();
	await expect(page).toHaveURL(/\/login\?/);
	await fillSignInForm(page);

	const claims = await finish(page, flow);
	expect(claims.email).toBe(PERSON.email);
	expect(problems).toEqual([]);
});

test("coming back refused from GitHub keeps the way to the app", async ({ page }) => {
	const problems = await watch(page);
	// GitHub's side of it: sends the browser back the way it does when someone presses Cancel.
	await page.route("https://github.com/**", (route) => {
		const asked = new URL(route.request().url());
		const back = new URL(asked.searchParams.get("redirect_uri") ?? "");
		back.searchParams.set("error", "access_denied");
		back.searchParams.set("state", asked.searchParams.get("state") ?? "");
		return route.fulfill({ status: 302, headers: { location: back.href } });
	});
	const flow = await goToSignIn(page);

	await page.getByRole("button", { name: "Continue with GitHub" }).click();
	await expect(page.getByRole("alert")).toHaveText("You chose not to sign in with GitHub.");

	await fillSignInForm(page);
	const claims = await finish(page, flow);
	expect(claims.email).toBe(PERSON.email);
	expect(problems).toEqual([]);
});

test.describe("someone whose session is gone", () => {
	/** Reaches a page as someone signed in, then goes back to it signed out. */
	async function signedOutAt(page: Page, reach: () => Promise<unknown>, pageName: RegExp) {
		await reach();
		await expect(page).toHaveURL(pageName);
		const signedPage = page.url();
		await page.context().clearCookies();
		await page.goto(signedPage, { waitUntil: "networkidle" });
		await expect(page).toHaveURL(/\/login\?.*sig=/);
	}

	test("signs in on the way back to being asked", async ({ page }) => {
		await signedOutAt(
			page,
			async () => {
				await signInToTheApp(page);
				await goToSignIn(page, { prompt: "consent" });
			},
			/\/consent\?/,
		);
		await fillSignInForm(page);
		await expect(page.getByRole("button", { name: "Allow" })).toBeVisible();
	});

	test("signs in on the way back to being refused", async ({ page }) => {
		await signedOutAt(
			page,
			async () => {
				await goToSignIn(page, {}, "refusing");
				await fillSignInForm(page);
			},
			/\/no-access\?/,
		);
		await fillSignInForm(page);
		await expect(page.getByRole("heading", { name: "You do not have access" })).toBeVisible();
	});
});

test("someone refused can still leave once the page has been open too long", async ({ page }) => {
	const problems = await watch(page);
	await goToSignIn(page, {}, "refusing");
	await fillSignInForm(page);
	await expect(page).toHaveURL(/\/no-access\?/);

	const stale = new URL(page.url());
	stale.searchParams.set("exp", "1");
	await page.goto(stale.href, { waitUntil: "networkidle" });
	await page.getByRole("button", { name: "Use another account" }).click();

	await expect(page.getByRole("heading", { name: "Sign in to Gateweave ID" })).toBeVisible();
	const signedIn = await page.request.get("/api/auth/get-session");
	expect(await signedIn.json()).toBeNull();
	expect(problems).toEqual([]);
});
