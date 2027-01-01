import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
} from "@tanstack/react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetLoadedPages, loadAfresh } from "./session-end";

// The router moves between pages only in a browser: it is told it runs in one, with the little of a
// window it reads.
beforeEach(() => {
	vi.stubGlobal("window", {
		addEventListener() {},
		removeEventListener() {},
		scrollTo() {},
		location: { href: "https://id.example.com/" },
		history: { state: {} },
		sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
		document: {},
	});
});
afterEach(() => vi.unstubAllGlobals());

/** A stand-in for the app: a signed-in page whose loader reads what belongs to whoever is signed in. */
function stage() {
	const session = { who: "ada" };
	let answer: (() => void) | null = null;
	const root = createRootRoute();
	const login = createRoute({ getParentRoute: () => root, path: "/login" });
	const inside = createRoute({
		getParentRoute: () => root,
		path: "/workspaces/$slug",
		loader: async () => {
			const who = session.who;
			// The second person's answer waits, as a real request does, so what shows meanwhile is seen.
			if (who !== "ada") await new Promise<void>((resolve) => (answer = resolve));
			return { pageOf: who };
		},
	});
	// The stand-ins take paths the app has, so the app's route types hold for them.
	const router = createRouter({
		routeTree: root.addChildren([login, inside]),
		history: createMemoryHistory({ initialEntries: ["/workspaces/acme"] }),
		defaultPreloadStaleTime: 0,
		isServer: false,
	});
	const shown = () =>
		router.state.matches.find((match) => match.routeId === "/workspaces/$slug")?.loaderData as
			| { pageOf: string }
			| undefined;
	const meanwhile = () => new Promise((resolve) => setTimeout(resolve, 30));
	return { session, router, shown, meanwhile, answer: () => answer?.() };
}

it("shows the last person's page again when a sign-out only moves within the page", async () => {
	const { session, router, shown, meanwhile } = stage();
	await router.load();
	await router.navigate({ to: "/login" });

	// An in-page move to the sign-in page and a reload of the data, then another person signs in.
	session.who = "bo";
	void router.invalidate();
	void router.navigate({ to: "/workspaces/$slug", params: { slug: "acme" } });
	await meanwhile();
	expect(shown()).toEqual({ pageOf: "ada" });
});

it("shows the next person nothing of the last one once the kept pages are dropped", async () => {
	const { session, router, shown, meanwhile, answer } = stage();
	await router.load();
	await router.navigate({ to: "/login" });

	forgetLoadedPages(router);
	session.who = "bo";
	const opening = router.navigate({ to: "/workspaces/$slug", params: { slug: "acme" } });
	await meanwhile();
	expect(shown()).toBeUndefined();
	expect(router.state.matches.map((match) => match.routeId)).toContain("/login");
	answer();
	await opening;
	expect(shown()).toEqual({ pageOf: "bo" });
});

it("leaves by a full load of the page it is given", () => {
	const assign = vi.fn();
	loadAfresh("/login?email=bo%40example.com", { assign });
	expect(assign).toHaveBeenCalledWith("/login?email=bo%40example.com");
});
