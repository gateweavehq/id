import { APP_PORT } from "./ports.ts";

// What `server.mjs` puts in the database before the tests start, and the tests rely on. It runs under
// Node without a build, so this file has to stay plain enough for Node to read as it is.

/**
 * The app the tests play. `server.mjs` answers at this address, because `page.route` does not see where
 * a redirect leads, and the tests do what the app's server would.
 */
export const APP = {
	name: "Browser Test App",
	port: APP_PORT,
	redirectUri: `http://localhost:${APP_PORT}/callback`,
};

/**
 * A `state` that begins with this makes the app take a few seconds to answer, as one does. The page
 * that sent the browser there shows, and runs, for that long. A test cannot hold the answer back
 * itself: `page.route` does not see where a redirect leads.
 */
export const SLOW_STATE = "take-your-time-";

/**
 * And with this, six seconds: longer than a test takes to move a sign-in page's clock past the time it
 * waits before it asks whether anything came of the attempt that left it (`GIVE_BACK_AFTER` in
 * `lib/sign-in-latch`), and for the page to ask.
 */
export const VERY_SLOW_STATE = "take-all-day-";

/** Someone who already has an account, so that a test about something else need not make one. */
export const PERSON = {
	name: "Seeded Person",
	email: "seeded-person@example.com",
	password: "a-long-password-for-browser-tests",
};

/** Someone whose workspace asks for two-factor sign-in. */
export const TWO_FACTOR_PERSON = {
	name: "Two Factor Person",
	email: "two-factor-person@example.com",
	password: "a-long-password-for-two-factor-tests",
};
