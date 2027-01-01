import type { Phrase } from "./phrase";
import type { WorkspaceDetails } from "./workspace";

/**
 * What goes with a deleted workspace besides its members: its apps, with their secrets and machine
 * clients (migration 0007's trigger), and its groups (0010's cascade). Empty when it has neither.
 */
export function deleteTakes(details: Pick<WorkspaceDetails, "apps" | "groups">, t: Phrase): string {
	const appCount = details.apps.length;
	const groupCount = details.groups.length;
	const apps = appCount === 1 ? t("1 app") : t("{count} apps", { count: appCount });
	const groups = groupCount === 1 ? t("1 group") : t("{count} groups", { count: groupCount });
	if (appCount > 0 && groupCount > 0) {
		return t(
			"It takes {apps} and {groups} with it: nobody can sign in to its apps again, and their secrets and machine clients stop working.",
			{ apps, groups },
		);
	}
	if (appCount > 0) {
		return t(
			"It takes {apps} with it: nobody can sign in to its apps again, and their secrets and machine clients stop working.",
			{ apps },
		);
	}
	return groupCount > 0 ? t("It takes {groups} with it.", { groups }) : "";
}
