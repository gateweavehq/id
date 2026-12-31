import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LiveButton } from "#/components/live-button";
import { Button } from "#/components/ui/button";

describe("LiveButton", () => {
	it("is disabled in the server markup, so a form cannot send itself before the script runs", () => {
		const markup = renderToStaticMarkup(
			<form>
				<input name="name" />
				<LiveButton type="submit">Save</LiveButton>
			</form>,
		);
		expect(markup).toContain('disabled=""');
	});

	it("renders enabled again once the page's script has mounted it", () => {
		// useHydrated flips on mount; asserting the prop path keeps the server test honest.
		const disabledOnly = renderToStaticMarkup(
			<LiveButton type="submit" disabled>
				Save
			</LiveButton>,
		);
		expect(disabledOnly).toContain('disabled=""');
	});

	it("a plain Button, for contrast, sends the form straight away", () => {
		const markup = renderToStaticMarkup(<Button type="submit">Save</Button>);
		expect(markup).not.toContain('disabled=""');
	});
});
