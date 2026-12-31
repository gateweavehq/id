import { inEnglish, type Phrase } from "./phrase";
import { SECOND_FACTOR_MISSING } from "./sign-in-method";
import { roleName } from "./workspace";

/** What the audit log records, and how the account page says it. */
export const AUDIT_EVENT_TYPES = [
	"account_created",
	"account_deleted",
	"sign_in",
	"sign_in_failed",
	"two_factor_asked",
	"app_sign_in",
	"refused",
	"consent_granted",
	"consent_denied",
	"consent_revoked",
	"token_revoked",
	"sessions_revoked",
	"password_changed",
	"password_refused",
	"password_link_made",
	"email_change_asked",
	"email_changed",
	"passkey_added",
	"passkey_removed",
	"factor_confirmed",
	"factor_confirm_failed",
	"two_factor_enabled",
	"two_factor_disabled",
	"recovery_codes_replaced",
	"provider_linked",
	"provider_unlinked",
	"app_added",
	"app_changed",
	"app_secret_replaced",
	"app_deleted",
	"app_groups_changed",
	"machine_client_added",
	"machine_client_deleted",
	"group_created",
	"group_renamed",
	"group_deleted",
	"group_member_added",
	"group_member_removed",
	"workspace_created",
	"workspace_renamed",
	"workspace_deleted",
	"workspace_two_factor_changed",
	"member_invited",
	"invitation_canceled",
	"invitation_accepted",
	"invitation_declined",
	"member_role_changed",
	"member_removed",
	"member_left",
	"deployment_sign_up_changed",
	"deployment_invitation_created",
	"deployment_invitation_canceled",
	"deployment_allow_added",
	"deployment_allow_removed",
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

export interface AuditActivity {
	id: string;
	/** When, as the server serializes a date. */
	at: string | Date;
	type: string;
	/** The app's name where it still has one, and its id otherwise. */
	app: string | null;
	ip: string | null;
	device: string | null;
	detail: string | null;
	/** Whether someone else did this to the person reading it. */
	byOther?: boolean | undefined;
	/** The name of the other person in it, while they have an account. */
	other?: string | null | undefined;
}

/** What a workspace's event keeps in `detail`, read with care: the log outlives what wrote it. */
function workspaceDetail(
	detail: string | null,
	t: Phrase,
): { workspace: string; role: string | undefined } {
	let parsed: { workspace?: unknown; role?: unknown } = {};
	try {
		parsed = JSON.parse(detail ?? "{}");
	} catch {
		// Words without the name are still better than nothing.
	}
	return {
		workspace: typeof parsed?.workspace === "string" ? parsed.workspace : t("a workspace"),
		role: typeof parsed?.role === "string" ? t(roleName(parsed.role).toLowerCase()) : undefined,
	};
}

/** Whether a workspace turned its rule on. What cannot be read says off, the plainer of the two. */
function requiredIn(detail: string | null): boolean {
	try {
		return JSON.parse(detail ?? "{}")?.required === true;
	} catch {
		return false;
	}
}

/** What an app's event keeps in `detail`: its name is all that is left once it is deleted. */
function appDetail(
	detail: string | null,
	app: string | null,
	t: Phrase,
): { app: string; workspace?: string } {
	let parsed: { workspace?: unknown; name?: unknown } = {};
	try {
		parsed = JSON.parse(detail ?? "{}");
	} catch {
		// Words without the names are still better than nothing.
	}
	return {
		app: typeof parsed?.name === "string" ? parsed.name : (app ?? t("an app")),
		...(typeof parsed?.workspace === "string" && { workspace: parsed.workspace }),
	};
}

/** The groups an app was kept to, once it has said. None is every member. */
function groupsNamedIn(detail: string | null): string[] | undefined {
	try {
		const groups: unknown = JSON.parse(detail ?? "{}")?.groups;
		return Array.isArray(groups) && groups.every((group) => typeof group === "string")
			? groups
			: undefined;
	} catch {
		return undefined;
	}
}

/** What a group's event keeps in `detail`. The group may be gone, and the workspace with it. */
function groupDetail(
	detail: string | null,
	t: Phrase,
): {
	group: string;
	name: string | undefined;
	was: string;
	workspace: string;
} {
	let parsed: { group?: unknown; was?: unknown } = {};
	try {
		parsed = JSON.parse(detail ?? "{}");
	} catch {
		// Words without the name are still better than nothing.
	}
	const called = (name: unknown) =>
		typeof name === "string" ? t("the group {name}", { name }) : t("a group");
	return {
		group: called(parsed?.group),
		name: typeof parsed?.group === "string" ? parsed.group : undefined,
		was: called(parsed?.was),
		workspace: workspaceDetail(detail, t).workspace,
	};
}

const SIGNED_IN_WITH: Record<string, string> = {
	password: "Signed in with a password",
	passkey: "Signed in with a passkey",
	github: "Signed in with GitHub",
	code: "Signed in with a code sent by email",
	totp: "Signed in with an authenticator app",
	recovery_code: "Signed in with a recovery code",
};

const SIGN_IN_FAILED_WITH: Record<string, string> = {
	password: "A sign-in with a password failed",
	passkey: "A sign-in with a passkey failed",
	github: "A sign-in with GitHub failed",
	code: "A sign-in with a code sent by email failed",
	totp: "A sign-in with an authenticator app failed",
	recovery_code: "A sign-in with a recovery code failed",
};

/** A person's own event, in their words. A type this build has not heard of says so plainly. */
export function describeActivity(
	{ type, app, detail, byOther, other }: AuditActivity,
	t: Phrase = inEnglish,
): string {
	const theApp = app ?? t("an app");
	const someone = other ?? t("Someone");
	const somebody = other ?? t("someone");
	const provider = () => (detail === "github" ? "GitHub" : (detail ?? t("a sign-in provider")));
	switch (type as AuditEventType) {
		case "account_created":
			return t("Created this account");
		case "account_deleted":
			return t("Deleted this account");
		case "sign_in":
			return t((detail && SIGNED_IN_WITH[detail]) || "Signed in");
		case "sign_in_failed":
			return t((detail && SIGN_IN_FAILED_WITH[detail]) || "A sign-in failed");
		case "two_factor_asked":
			return t("Entered the right password, and was asked for a code");
		case "app_sign_in":
			return t("Signed in to {app}", { app: theApp });
		case "refused":
			return detail?.endsWith(SECOND_FACTOR_MISSING)
				? t("Was refused entry to {app}, whose workspace asks for two-factor sign-in", {
						app: theApp,
					})
				: t("Was refused entry to {app}", { app: theApp });
		case "consent_granted":
			return t("Allowed {app} to see this account", { app: theApp });
		case "consent_denied":
			return t("Turned down {app}", { app: theApp });
		case "consent_revoked":
			return t("Stopped allowing {app} to see this account", {
				app: appDetail(detail, app, t).app,
			});
		case "token_revoked":
			return t("Ended {app}'s access", { app: theApp });
		case "sessions_revoked":
			if (detail === "single") return t("Signed out one browser");
			if (detail === "others") return t("Signed out other browsers");
			if (detail === "everywhere") return t("Signed out everywhere");
			return t("Ended browser sessions");
		case "password_changed":
			if (detail === "first") return t("Added a password");
			if (detail === "link")
				return t("A new password was chosen with a link from this server's owner");
			return detail === "removed" ? t("Removed the password") : t("Changed the password");
		case "password_refused":
			// What happened, and not who did it: the row under it asks whether it was them.
			return t("A wrong password was entered on the account page");
		case "password_link_made":
			if (byOther) {
				return t("{who} made a link to choose a new password for this account", { who: someone });
			}
			return t("Made a link to choose a new password for {who}", { who: somebody });
		case "email_change_asked":
			return detail
				? t("Asked to change the address to {address}", { address: detail })
				: t("Asked to change the address");
		case "email_changed": {
			// Stored as "old@example.org to new@example.org". An address holds no space.
			const [from, to] = detail?.split(" to ") ?? [];
			if (from && to) return t("Changed the address from {from} to {to}", { from, to });
			return from
				? t("Changed the address from {address}", { address: from })
				: t("Changed the address");
		}
		case "passkey_added":
			return t("Added a passkey");
		case "passkey_removed":
			return detail === "operator"
				? t("Your passkeys were removed for you, at your request")
				: t("Removed a passkey");
		case "factor_confirmed":
			return detail === "passkey"
				? t("Confirmed it was you with a passkey")
				: t("Confirmed it was you with an authenticator app");
		case "factor_confirm_failed":
			return detail === "passkey"
				? t("A confirmation with a passkey failed")
				: t("A confirmation with an authenticator app failed");
		case "two_factor_enabled":
			return t("Turned on two-factor sign-in");
		case "two_factor_disabled":
			return detail === "operator"
				? t("Two-factor sign-in was turned off for you, at your request")
				: t("Turned off two-factor sign-in");
		case "recovery_codes_replaced":
			return t("Replaced the recovery codes");
		case "provider_linked":
			return t("Connected {provider}", { provider: provider() });
		case "provider_unlinked":
			return t("Disconnected {provider}", { provider: provider() });
		case "app_added": {
			const added = appDetail(detail, app, t);
			return added.workspace
				? t("Added {app} to {workspace}", { app: added.app, workspace: added.workspace })
				: t("Added {app}", { app: added.app });
		}
		case "app_changed":
			return t("Changed the app {app}", { app: appDetail(detail, app, t).app });
		case "app_secret_replaced":
			return t("Replaced the secret of {app}", { app: appDetail(detail, app, t).app });
		case "app_deleted":
			return t("Deleted the app {app}", { app: appDetail(detail, app, t).app });
		case "app_groups_changed": {
			const called = appDetail(detail, app, t).app;
			const groups = groupsNamedIn(detail);
			if (!groups) return t("Changed who can use {app}", { app: called });
			return groups.length > 0
				? t("Kept {app} to {groups}", { app: called, groups: groups.join(", ") })
				: t("Opened {app} to everyone in {workspace}", {
						app: called,
						workspace: workspaceDetail(detail, t).workspace,
					});
		}
		case "machine_client_added": {
			const added = appDetail(detail, app, t);
			return added.workspace
				? t("Added the machine client {app} to {workspace}", {
						app: added.app,
						workspace: added.workspace,
					})
				: t("Added the machine client {app}", { app: added.app });
		}
		case "machine_client_deleted":
			return t("Deleted the machine client {app}", { app: appDetail(detail, app, t).app });
		case "group_created": {
			const { group, workspace } = groupDetail(detail, t);
			return t("Made {group} in {workspace}", { group, workspace });
		}
		case "group_renamed": {
			const { name, was, workspace } = groupDetail(detail, t);
			return name
				? t("Renamed {group} to {name} in {workspace}", { group: was, name, workspace })
				: t("Renamed {group} in {workspace}", { group: was, workspace });
		}
		case "group_deleted": {
			const { group, workspace } = groupDetail(detail, t);
			return t("Deleted {group} from {workspace}", { group, workspace });
		}
		case "group_member_added": {
			const { group, workspace } = groupDetail(detail, t);
			if (byOther) {
				return t("{who} added you to {group} in {workspace}", { who: someone, group, workspace });
			}
			return other
				? t("Added {who} to {group} in {workspace}", { who: other, group, workspace })
				: t("Joined {group} in {workspace}", { group, workspace });
		}
		case "group_member_removed": {
			const { group, workspace } = groupDetail(detail, t);
			if (byOther) {
				return t("{who} took you out of {group} in {workspace}", {
					who: someone,
					group,
					workspace,
				});
			}
			return other
				? t("Took {who} out of {group} in {workspace}", { who: other, group, workspace })
				: t("Left {group} in {workspace}", { group, workspace });
		}
		case "workspace_created":
			return t("Created the workspace {workspace}", {
				workspace: workspaceDetail(detail, t).workspace,
			});
		case "workspace_renamed":
			return t("Renamed a workspace to {workspace}", {
				workspace: workspaceDetail(detail, t).workspace,
			});
		case "workspace_deleted":
			return t("Deleted the workspace {workspace}", {
				workspace: workspaceDetail(detail, t).workspace,
			});
		case "workspace_two_factor_changed": {
			const { workspace } = workspaceDetail(detail, t);
			return requiredIn(detail)
				? t("Required two-factor sign-in for the apps of {workspace}", { workspace })
				: t("Stopped requiring two-factor sign-in for the apps of {workspace}", { workspace });
		}
		case "member_invited": {
			const { workspace, role } = workspaceDetail(detail, t);
			return role
				? t("Invited someone to {workspace} as {role}", { workspace, role })
				: t("Invited someone to {workspace}", { workspace });
		}
		case "invitation_canceled":
			return t("Withdrew an invitation to {workspace}", {
				workspace: workspaceDetail(detail, t).workspace,
			});
		case "invitation_accepted":
			return t("Joined {workspace}", { workspace: workspaceDetail(detail, t).workspace });
		case "invitation_declined":
			return t("Turned down an invitation to {workspace}", {
				workspace: workspaceDetail(detail, t).workspace,
			});
		case "member_left":
			return t("Left {workspace}", { workspace: workspaceDetail(detail, t).workspace });
		case "member_role_changed": {
			const { workspace, role = t("something else") } = workspaceDetail(detail, t);
			if (byOther) {
				return t("{who} made you {role} of {workspace}", { who: someone, role, workspace });
			}
			return other
				? t("Made {who} {role} of {workspace}", { who: other, role, workspace })
				: t("Became {role} of {workspace}", { role, workspace });
		}
		case "member_removed": {
			const { workspace } = workspaceDetail(detail, t);
			if (byOther) return t("{who} removed you from {workspace}", { who: someone, workspace });
			return t("Removed {who} from {workspace}", { who: somebody, workspace });
		}
		case "deployment_sign_up_changed":
			return detail === "open"
				? t("Opened sign-up on this server")
				: t("Closed sign-up on this server");
		case "deployment_invitation_created":
			return t("Invited someone to this server");
		case "deployment_invitation_canceled":
			return t("Withdrew an invitation to this server");
		case "deployment_allow_added":
			return detail === "domain"
				? t("Added a domain to this server's sign-up list")
				: t("Added an address to this server's sign-up list");
		case "deployment_allow_removed":
			return detail === "domain"
				? t("Removed a domain from this server's sign-up list")
				: t("Removed an address from this server's sign-up list");
		default:
			return type;
	}
}
