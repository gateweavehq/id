// How many test servers a run has, and where the worker that asks finds its own.
import { resolve } from "node:path";
import { serverFolder, serverPort, workerCount, workerIndex } from "./own-servers.ts";

export const ROOT = resolve(import.meta.dirname, "..");

// ID_E2E_PORT moves the first server, so two checkouts can run the tests at once. The next workers'
// servers are at 4832, 4932 and so on.
export const BASE_PORT = Number(process.env.ID_E2E_PORT) || 4732;

/** The stand-in app's. One answers for every server, because it keeps nothing. */
export const APP_PORT = BASE_PORT + 1;
/** Where the stand-in app also answers for Turnstile's Siteverify (see e2e/server.mjs). */
export const TURNSTILE_STAND_IN_PATH = "/turnstile/v0/siteverify";
/** What the apps in every server's database are, for the tests to sign in to. */
export const APPS_FILE = resolve(ROOT, ".wrangler/e2e/apps.json");

/** ID_E2E_WORKERS overrides what the machine is given. */
export const WORKERS = workerCount("ID_E2E_WORKERS");

/** This worker's own server, and where its local email binding saves each message. */
export const E2E_PORT = serverPort(BASE_PORT, workerIndex(WORKERS));
export const OUTBOX = resolve(serverFolder(ROOT, E2E_PORT), ".wrangler/tmp/email");
