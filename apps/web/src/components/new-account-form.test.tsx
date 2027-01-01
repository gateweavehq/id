import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewAccountForm } from "#/components/new-account-form";

// The server refuses a longer password in English words that no page can translate.
describe("NewAccountForm", () => {
	it("takes no longer password than the server does", () => {
		const html = renderToStaticMarkup(
			<NewAccountForm action="Create account" submit={async () => null} />,
		);
		expect(html.match(/type="password"[^>]*maxLength="128"/g)).toHaveLength(2);
	});
});
