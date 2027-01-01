import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import en from "../messages/en.json";
import tr from "../messages/tr.json";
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
			expect(html).toMatch(new RegExp(`<main lang="${locale}"`));
			expect(html.match(/<h1\b[^>]*>([^<]*)<\/h1>/)?.[1]).toBe(heading);
			expect(html).toContain(`<html lang="${locale}"`);
		}),
	);
	expect(id.outbound).toEqual([]);
});

it("shows the pages a Turkish sign-in page links to in Turkish too", async () => {
	const english = new Map(Object.entries(en).map(([key, words]) => [words, key]));
	let ip = 100;
	const page = async (path: string, language: string) => {
		const response = await id.fetch(`${origin}${path}`, {
			headers: { "cf-connecting-ip": `203.0.113.${++ip}`, "accept-language": language },
		});
		expect(response.status, `${path} in ${language}`).toBe(200);
		return response.text();
	};
	const heading = (html: string) => html.match(/<h1\b[^>]*>([^<]*)<\/h1>/)?.[1] ?? "";

	for (const path of ["/signup", "/forgot-password", "/request-refused?error=invalid_scope"]) {
		const inEnglish = await page(path, "en-US");
		const inTurkish = await page(path, "tr-TR");
		const key = english.get(heading(inEnglish)) as keyof typeof tr | undefined;
		expect(key, `${path}'s heading is a message`).toBeDefined();
		expect(inEnglish).toMatch(/<main lang="en"/);
		expect(inTurkish).toMatch(/<main lang="tr"/);
		expect(heading(inTurkish)).toBe(key && tr[key]);
	}
	const home = await page("/", "tr");
	expect(home).toMatch(/<main lang="tr"/);
	expect(home).toContain(tr.home_about);
	expect(home).toContain(`>${tr.login_submit}<`);
	expect(await page("/", "en")).toContain(en.home_about);
	// Legal sentences stay in English, also on a page that is not.
	expect(home).not.toContain('<footer lang="tr"');
	expect(id.outbound).toEqual([]);
});

it("says in the visit's language that a page is not there", async () => {
	const response = await id.fetch(`${origin}/no-such-page`, {
		headers: { "cf-connecting-ip": "203.0.113.150", "accept-language": "tr-TR" },
	});
	expect(response.status).toBe(404);
	const html = await response.text();
	expect(html).toContain('<html lang="tr"');
	expect(html.match(/<h1\b[^>]*>([^<]*)<\/h1>/)?.[1]).toBe(tr.missing_page);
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
	const words = await response.text();
	expect(words).toContain("Gateweave ID’ye giriş yapın");
	// A sentence with an address keeps its place for it, in the order of each language.
	expect(words).toContain(tr.reset_sent);
	expect(words).toContain(en.reset_sent);
});
