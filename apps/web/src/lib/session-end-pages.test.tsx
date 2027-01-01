import type { ComponentProps, ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

// What the pages do with the router's kept pages when a session ends, and before a sign-in.

const calls: string[] = [];
const router = {
	clearCache: () => calls.push("clearCache"),
	invalidate: async () => calls.push("invalidate"),
	navigate: async () => calls.push("navigate"),
};
const pressed: Record<string, () => unknown> = {};
const effects: (() => unknown)[] = [];
const press = ({ children, onClick }: ComponentProps<"button">) => {
	pressed[String(children)] = onClick as unknown as () => unknown;
	return <button type="button">{children}</button>;
};

vi.mock("react", async (original) => {
	const react = await original<typeof import("react")>();
	return { ...react, useEffect: (effect: () => unknown) => void effects.push(effect) };
});
vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: object) => ({
		...options,
		useSearch: () => ({}),
		useRouteContext: () => ({
			session: { user: { name: "A", email: "a@example.com" }, session: { id: "s" } },
		}),
		useLoaderData: () => ({
			session: { user: { email: "a@example.com" } },
			copy: { locale: "en", words: {} },
			ways: {},
		}),
	}),
	Link: ({ children }: ComponentProps<"a">) => <a href="/">{children}</a>,
	redirect: vi.fn(),
	useRouter: () => router,
}));
vi.mock("#/lib/auth-client", () => ({
	authClient: { signOut: async () => ({ data: {}, error: null }), $fetch: vi.fn() },
}));
vi.mock("#/lib/session", () => ({}));
vi.mock("#/lib/login-copy", () => ({ getLoginCopy: vi.fn() }));
vi.mock("#/lib/title", () => ({ useDocumentTitle: () => {} }));
vi.mock("#/lib/turnstile", () => ({ useTurnstile: () => ({ element: null }) }));
vi.mock("#/lib/sign-in-latch", () => ({
	useSignInLatch: () => ({}),
	useSignInBusy: () => false,
	takeWhenReady: vi.fn(),
}));
vi.mock("#/components/sign-in-progress", () => ({ SignInProgress: () => null }));
vi.mock("#/components/ui/button", () => ({ Button: press }));
vi.mock("#/components/live-button", () => ({ LiveButton: press }));
vi.mock("#/components/legal-links", () => ({ LegalLinks: () => null, useLegalLinks: () => ({}) }));
vi.mock("#/components/account-activity", () => ({ AccountActivity: () => null }));
vi.mock("#/components/account-apps", () => ({
	AccountApps: () => null,
	AccountProducts: () => null,
}));
const account: { deleted?: () => void; signedOut?: () => void } = {};
vi.mock("#/components/account-delete", () => ({
	AccountDelete: ({ onDeleted }: { onDeleted: () => void }) => {
		account.deleted = onDeleted;
		return null;
	},
}));
vi.mock("#/components/account-sessions", () => ({
	AccountSessions: ({ onSignedOut }: { onSignedOut: () => void }) => {
		account.signedOut = onSignedOut;
		return null;
	},
}));
vi.mock("#/components/account-passkeys", () => ({ AccountPasskeys: () => null }));
vi.mock("#/components/account-password", () => ({ AccountPassword: () => null }));
vi.mock("#/components/account-profile", () => ({ AccountProfile: () => null }));
vi.mock("#/components/account-sign-in", () => ({ AccountSignIn: () => null }));
vi.mock("#/components/account-two-factor", () => ({ AccountTwoFactor: () => null }));
vi.mock("#/components/account-workspaces", () => ({ AccountWorkspaces: () => null }));

const assign = vi.fn();
beforeEach(() => {
	calls.length = 0;
	effects.length = 0;
	assign.mockClear();
	vi.stubGlobal("window", { location: { assign, hash: "" } });
});

const show = (route: unknown) => {
	const Page = (route as { component: ComponentType }).component;
	renderToStaticMarkup(<Page />);
};

it("leaves the account page by a full load after signing out", async () => {
	show((await import("../routes/account")).Route);
	await pressed["Sign out"]?.();
	expect(assign).toHaveBeenCalledWith("/login");
	expect(calls).toEqual([]);
});

it("drops the kept pages after signing out everywhere and after deleting the account", async () => {
	show((await import("../routes/account")).Route);
	account.signedOut?.();
	account.deleted?.();
	expect(calls).toEqual(["clearCache", "clearCache"]);
});

it("drops the kept pages before it reloads the invitation page signed out", async () => {
	show((await import("../routes/join")).Route);
	await pressed["Sign out"]?.();
	expect(calls).toEqual(["clearCache", "invalidate"]);
});

it("drops the kept pages when the sign-in page opens", async () => {
	show((await import("../routes/login")).Route);
	for (const effect of effects) effect();
	expect(calls).toContain("clearCache");
});
