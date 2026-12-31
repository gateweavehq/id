import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LegalLinks } from "#/components/legal-links";
import { SayProvider, sayIn } from "#/lib/say";
import en from "../../messages/en.json";
import tr from "../../messages/tr.json";

const links = {
	notice: "https://legal.example/notice",
	privacy: "https://legal.example/privacy",
	terms: "https://legal.example/terms",
};

/** The words as the server hands them to a Turkish page (`server/login-copy.ts`). */
const turkish = sayIn(
	Object.fromEntries(
		Object.entries(en).map(([key, words]) => [words, (tr as Record<string, string>)[key] ?? words]),
	),
);

const names = (html: string) =>
	[...html.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map(([, name]) => name);

describe("LegalLinks", () => {
	it("names the links in the page's language", () => {
		const html = renderToStaticMarkup(
			<SayProvider value={turkish}>
				<LegalLinks links={links} />
			</SayProvider>,
		);
		expect(names(html)).toEqual(["Yasal bildirim", "Gizlilik", "Koşullar"]);
		expect(html).toContain('aria-label="Yasal"');
		expect(html).not.toContain('lang="en"');
	});

	it("leaves the sentence about agreeing in English, and says so", () => {
		const html = renderToStaticMarkup(
			<SayProvider value={turkish}>
				<LegalLinks links={links} agreeing />
			</SayProvider>,
		);
		expect(html).toMatch(/<p lang="en">By continuing, you agree to the .*>Terms<\/a>\.<\/p>/);
	});

	it("is in English on a page that is not translated", () => {
		const html = renderToStaticMarkup(<LegalLinks links={links} />);
		expect(names(html)).toEqual(["Legal notice", "Privacy", "Terms"]);
		expect(html).toContain('<footer lang="en"');
	});
});
