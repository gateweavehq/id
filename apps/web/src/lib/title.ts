import { useEffect } from "react";

/** The tab's name for a page with no title of its own, as `__root.tsx` sets it. */
export const PRODUCT_TITLE = "Gateweave ID";

/**
 * Names the browser tab after what is on screen, e.g. "Repositories · Gateweave ID", and gives the
 * product's name back when the page leaves or its title goes away. The router writes the root's
 * title only when it changes, so without the reset a page with no title of its own, such as the
 * sign-in page, kept the last page's (Mail found the same fault in MAIL-69).
 */
export function useDocumentTitle(title: string | undefined): void {
	useEffect(() => {
		if (!title) return;
		document.title = `${title} · ${PRODUCT_TITLE}`;
		return () => {
			document.title = PRODUCT_TITLE;
		};
	}, [title]);
}
