import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startId } from "./id-worker";

// What the built Worker tells a search engine and a link preview about each address.

const origin = "https://id.test";
const staging = "https://id-staging.test";

let id: Awaited<ReturnType<typeof startId>>;
let stagingId: Awaited<ReturnType<typeof startId>>;

beforeAll(async () => {
	id = await startId(origin);
	stagingId = await startId(staging, { settings: { GATEWEAVE_ENVIRONMENT: "staging" } });
});

afterAll(async () => {
	await id?.dispose();
	await stagingId?.dispose();
});

const robots = async (worker: typeof id, url: string) =>
	(await worker.fetch(url)).headers.get("x-robots-tag");

describe("search engines", () => {
	it.each(["/", "/login", "/signup", "/forgot-password"])("may list %s", async (path) => {
		expect(await robots(id, `${origin}${path}`)).toBeNull();
	});

	it.each([
		"/reset-password?token=abc",
		"/invitations/abc",
		"/join?token=abc",
		"/account",
		"/consent",
		"/login?client_id=abc",
		"/does-not-exist",
	])("are told not to list %s", async (path) => {
		expect(await robots(id, `${origin}${path}`)).toBe("noindex");
	});

	it("are told to list nothing of a staging deployment", async () => {
		expect(await robots(stagingId, `${staging}/`)).toBe("noindex");
		expect(await robots(stagingId, `${staging}/login`)).toBe("noindex");
		expect(await robots(stagingId, `${staging}/health/jobs`)).toBe("noindex");
	});
});

describe("a shared link", () => {
	it("carries a title and a description for its preview", async () => {
		const html = await (await id.fetch(`${origin}/login`)).text();
		expect(html).toContain('<meta property="og:type" content="website"');
		expect(html).toContain('<meta property="og:title" content="Gateweave ID"');
		expect(html).toMatch(/<meta property="og:description" content="Gateweave ID, [^"]+"/);
	});
});
