import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startId } from "./id-worker";

const origin = "https://id.test";
let id: Awaited<ReturnType<typeof startId>>;

beforeAll(async () => {
	id = await startId(origin);
});

afterAll(async () => {
	await id?.dispose();
});

it("renders each login request in its own language on the same Worker", async () => {
	const preferences = [
		["TR-tr,en;q=0.8", "tr"],
		["tr;q=0.4,en-US;q=0.9", "en"],
		["fr,tr;q=0.7,en;q=0.7", "tr"],
		["en;q=0.7,tr;q=0.7", "en"],
		["fr, *;q=0.9, tr;q=0", "en"],
		["en;q=0,*;q=1", "tr"],
		["tr;q=0,tr-TR;q=1,en;q=0.5", "en"],
		["*;q=0,tr-TR;q=0.7", "tr"],
		["*", "en"],
		["en;q=0.1,en-US;q=0.9,tr;q=0.5", "tr"],
		["tr-TR;q=0.5,en;q=0.5", "tr"],
		["en;q=0,tr;q=0,*;q=1", "en"],
		["tr;q=1.1, tr--TR, tr;q=oops", "en"],
		[null, "en"],
	] as const;

	await Promise.all(
		[...preferences, ...preferences].map(async ([header, locale], index) => {
			const response = await id.fetch(`${origin}/login`, {
				headers: {
					"cf-connecting-ip": `203.0.113.${index + 1}`,
					...(header !== null && { "accept-language": header }),
				},
			});
			expect(response.status, header ?? "missing Accept-Language").toBe(200);
			const html = await response.text();
			const heading = locale === "tr" ? "Gateweave ID’ye giriş yapın" : "Sign in to Gateweave ID";
			const title = html.match(/<h1\b([^>]*)>([^<]*)<\/h1>/);
			expect(title?.[1]).toContain(`lang="${locale}"`);
			expect(title?.[2]).toBe(heading);
			expect(html).toContain('<html lang="en"');
		}),
	);
	expect(id.outbound).toEqual([]);
});

it("keeps the language-specific login server function out of caches", async () => {
	const assets = resolve(import.meta.dirname, "../dist/server/assets");
	const resolver = readdirSync(assets).find((file) =>
		/^__23tanstack-start-server-fn-resolver-.*\.js$/.test(file),
	);
	const source = resolver ? readFileSync(join(assets, resolver), "utf8") : "";
	const functionId =
		/"([0-9a-f]{64})": \{\s*functionName: "getLoginCopy_createServerFn_handler"/.exec(source)?.[1];
	if (!functionId) throw new Error("No getLoginCopy server function in the build");

	const response = await id.fetch(`${origin}/_serverFn/${functionId}`, {
		headers: {
			origin,
			accept: "application/json",
			"accept-language": "tr-TR",
			"cf-connecting-ip": "203.0.113.200",
			"x-tsr-serverFn": "true",
		},
	});
	expect(response.status).toBe(200);
	expect(response.headers.get("cache-control")).toBe("private, no-store");
	expect(await response.text()).toContain("Gateweave ID’ye giriş yapın");
});
