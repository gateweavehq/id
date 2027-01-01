import { getRouteApi } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Translated } from "#/components/translated";

const root = getRouteApi("__root__");

/** The visit's language and its words. Missing only if the root itself did not load. */
export function useRootCopy() {
	return root.useLoaderData()?.copy;
}

/** For what is shown in place of a page, and so outside that page's own `Translated`. */
export function InRootLanguage({ children }: { children: ReactNode }) {
	const copy = useRootCopy();
	return copy ? <Translated copy={copy}>{children}</Translated> : children;
}
