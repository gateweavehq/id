import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Notice } from "#/components/notice";
import { Status } from "#/components/status";
import { Button } from "#/components/ui/button";

describe("a button whose request runs", () => {
	it("reads as unavailable but is not disabled, so it keeps the focus", () => {
		const html = renderToStaticMarkup(<Button pending>Sign in</Button>);
		expect(html).toContain('aria-disabled="true"');
		expect(html).toMatch(/\sdata-pending=""/);
		expect(html).not.toMatch(/\sdisabled(=|\s|>)/);
		expect(html).not.toMatch(/\spending=/);
	});

	it("is a plain button otherwise", () => {
		const html = renderToStaticMarkup(<Button>Sign in</Button>);
		expect(html).not.toContain("aria-disabled");
		expect(html).not.toMatch(/\sdata-pending=/);
	});
});

describe("a result a screen reader hears", () => {
	it("is in the page before its words come", () => {
		expect(renderToStaticMarkup(<Status shown={false}>Saved.</Status>)).toBe(
			'<p role="status" class="sr-only"></p>',
		);
		expect(
			renderToStaticMarkup(
				<Status shown className="text-sm">
					Saved.
				</Status>,
			),
		).toBe('<p role="status" class="text-sm">Saved.</p>');
	});
});

describe("a notice that is the whole page", () => {
	it("has a first-level heading to find", () => {
		expect(renderToStaticMarkup(<Notice heading="h1" title="Page not found" />)).toContain(
			'<h1 class="text-base font-medium">Page not found</h1>',
		);
		expect(renderToStaticMarkup(<Notice title="Nothing here" />)).toContain("<h2");
	});
});
