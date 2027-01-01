import type { AnyRouter } from "@tanstack/react-router";

/**
 * After a session ended in this page: a full load of `href`. The router keeps every page it loaded,
 * with what its loaders returned, and shows a kept page at once when it is opened again; a full load
 * starts with none.
 */
export function loadAfresh(
	href: string,
	location: { assign(href: string): void } = window.location,
) {
	location.assign(href);
}

/**
 * For a page that stays on screen after a session ended, and for the sign-in page: drops every page
 * the router kept, so whatever is opened next is loaded for whoever is signed in by then.
 */
export function forgetLoadedPages(router: Pick<AnyRouter, "clearCache">) {
	router.clearCache();
}
