import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders, setResponseHeader } from "@tanstack/react-start/server";
import { serverFnText } from "./schema";
import type { WorkspaceDetails } from "./workspace";

/** What a workspace's page starts from: its details, or why there are none. */
export type FirstWorkspaceRead =
	{ details: WorkspaceDetails } | { missing: true } | { failed: true };

/**
 * The same answer as `/workspaces/get`, for the signed-in person, read while the page is made, so it
 * arrives with its members instead of empty and asking once its script has run. The endpoint
 * decides who may see what, as it does when the page asks it after a change.
 */
export const getWorkspaceDetails = createServerFn({ method: "GET" })
	.validator(serverFnText(200))
	.handler(async ({ data: slug }): Promise<FirstWorkspaceRead> => {
		const { getAuth } = await import("#/server/auth");
		// Whom a workspace holds is for its members only, so nothing on the way keeps it.
		setResponseHeader("Cache-Control", "private, no-store");
		try {
			const details = await getAuth().api.getWorkspace({
				query: { slug },
				headers: getRequestHeaders(),
			});
			return { details: details as WorkspaceDetails };
		} catch (error) {
			const status = (error as { statusCode?: unknown }).statusCode;
			return status === 404 ? { missing: true } : { failed: true };
		}
	});
