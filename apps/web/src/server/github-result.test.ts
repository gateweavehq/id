import { expect, it } from "vitest";
import { gitHubResult } from "./github-result";

const callback = new Request("https://id.test/api/auth/callback/github?code=sample&state=sample");
const to = (location: string) => new Response(null, { status: 302, headers: { location } });

it("tells a fault of the server from what a person chose", () => {
	expect(gitHubResult(callback, to("/login?error=invalid_code"))).toBe("invalid_code");
	expect(gitHubResult(callback, to("/login?error=access_denied"))).toBeNull();
	expect(gitHubResult(callback, new Response(null, { status: 500 }))).toBe("server_error");
	const elsewhere = new Request("https://id.test/api/auth/session");
	expect(gitHubResult(elsewhere, new Response(null, { status: 500 }))).toBeNull();
});
