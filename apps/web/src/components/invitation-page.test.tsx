import type { ComponentProps, ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

// An invitation opened while signed in with another account offers to change the account.

const signOut = vi.fn(async () => ({ data: {}, error: null }));
const pressed: Record<string, () => unknown> = {};

// The page learns from the server that the invitation is not there for this account.
vi.mock("react", async (original) => {
	const react = await original<typeof import("react")>();
	return {
		...react,
		useState: (initial: unknown) => react.useState(initial === "loading" ? "missing" : initial),
		useEffect: () => {},
	};
});
vi.mock("@tanstack/react-router", () => ({
	getRouteApi: () => ({ useLoaderData: () => ({}) }),
	createFileRoute: () => (options: object) => ({
		...options,
		useParams: () => ({ id: "abc123" }),
		useRouteContext: () => ({ email: "other@example.com" }),
		useLoaderData: () => ({ locale: "en", words: {} }),
	}),
	Link: ({ children }: ComponentProps<"a">) => <a href="/workspaces">{children}</a>,
	redirect: vi.fn(),
	useRouter: () => ({}),
}));
vi.mock("#/lib/auth-client", () => ({ authClient: { signOut } }));
vi.mock("#/lib/session", () => ({ getSession: vi.fn() }));
vi.mock("#/lib/login-copy", () => ({ getLoginCopy: vi.fn() }));
vi.mock("#/lib/title", () => ({ useDocumentTitle: () => {} }));
vi.mock("#/components/live-button", () => ({
	LiveButton: ({ children, onClick }: ComponentProps<"button">) => {
		pressed[String(children)] = onClick as unknown as () => unknown;
		return <button type="button">{children}</button>;
	},
}));

it("signs out and asks for the other account, which comes back to the invitation", async () => {
	const assign = vi.fn();
	vi.stubGlobal("window", { location: { assign } });
	const { Route } = await import("../routes/invitations.$id");
	const Page = (Route as unknown as { component: ComponentType }).component;

	const html = renderToStaticMarkup(<Page />);
	expect(html).toContain("another address");
	expect(html).not.toContain("abc123");
	await pressed["Use another account"]?.();

	expect(signOut).toHaveBeenCalledOnce();
	expect(assign).toHaveBeenCalledWith("/login?redirect=%2Finvitations%2Fabc123");
});
