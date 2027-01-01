import { inEnglish, type Phrase } from "./phrase";
import { check, matching, maxLength, minLength, pipe, string } from "./schema";
import { holdsWebAddress } from "./web-address";

/** What a workspace is and who may do what in it. The server and the pages decide alike from here. */

export const WORKSPACE_ROLES = ["owner", "admin", "member"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

/** Who an invitation can make someone. An owner is made afterwards, by another owner, on purpose. */
export const INVITED_ROLES = ["admin", "member"] as const;

const NAME_LIMIT = 60;
const SLUG_LIMIT = 40;

/**
 * Control characters, and those that are there to hide or reorder text. The two joiners stay out of
 * this: Persian and the languages of India need them to spell words, and emoji to draw some.
 */
const HIDDEN_CHARACTERS = /[\p{Cc}\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

/**
 * The accents of Latin, Greek and Cyrillic letters, and the vowel points of Arabic and Hebrew. The
 * marks of other scripts stay: in Thai or Hindi they are the vowels and tones that tell words apart.
 */
const OPTIONAL_MARKS =
	/(?<!(?![\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}\p{sc=Arabic}\p{sc=Hebrew}])\p{L}\p{M}*)\p{M}|(?=\p{M})\p{Default_Ignorable_Code_Point}/gu;

/** Text as a search reads it: without case or accents, and with every Turkish i as one letter. */
export function searchableText(text: string): string {
	return text.normalize("NFKD").replace(OPTIONAL_MARKS, "").toLowerCase().replaceAll("ı", "i");
}

/** Whether each word typed is in one of these texts, in any order, as `searchableText` reads them. */
export function holdsWords(search: string, texts: readonly string[]): boolean {
	const held = texts.map(searchableText);
	return searchableText(search)
		.split(/\s+/)
		.every((word) => held.some((text) => text.includes(word)));
}

/** A name with everything that only looks different taken out, for comparing with another. */
export function comparableName(name: string): string {
	return name
		.normalize("NFKC")
		.toLowerCase()
		.replace(OPTIONAL_MARKS, "")
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

/** The rules every workspace and app name met before addresses were refused. */
export const keptName = pipe(
	string(),
	minLength(1, "Enter a name."),
	// Written out, as the page looks its translation up by these words. A test holds them to the limit.
	maxLength(NAME_LIMIT, "Enter a name of at most 60 characters."),
	check((name: string) => name === name.trim(), "A name cannot start or end with a space."),
	check((name: string) => !name.includes("://"), "A name cannot hold a link."),
	check((name: string) => !HIDDEN_CHARACTERS.test(name), "A name cannot hold control characters."),
	check(
		(name: string) => !comparableName(name).includes("gateweave"),
		"A name cannot hold Gateweave.",
	),
);

export const NAME_WITH_LINK = "A name cannot hold a link.";

/**
 * A workspace's name goes into invitations, to addresses its members do not need to know. Letting it
 * hold a link or hidden characters would make those a way to send anyone anything from this domain,
 * and the same goes for sounding like the people who run it.
 */
export const workspaceName = pipe(
	keptName,
	check((name: string) => !holdsWebAddress(name), NAME_WITH_LINK),
);

/** An app's name is shown to people when they are asked about it, so it follows the same rules. */
export const appName = workspaceName;

/**
 * A group's name goes to apps in a claim, where they match on it. So it needs something to match, and
 * nothing that hides what it says.
 */
export const groupName = pipe(
	string(),
	minLength(1, "Enter a name."),
	// Written out, as the page looks its translation up by these words. A test holds them to the limit.
	maxLength(NAME_LIMIT, "Enter a name of at most 60 characters."),
	check((name: string) => name === name.trim(), "A name cannot start or end with a space."),
	check((name: string) => !HIDDEN_CHARACTERS.test(name), "A name cannot hold control characters."),
	check((name: string) => comparableName(name) !== "", "A name needs a letter or a digit."),
);

export const workspaceSlug = pipe(
	string(),
	matching(
		/^[a-z0-9]+(-[a-z0-9]+)*$/,
		"An address can hold lowercase letters, digits and single hyphens.",
	),
	minLength(2, "Enter an address of at least 2 characters."),
	// Written out, as the page looks its translation up by these words. A test holds them to the limit.
	maxLength(SLUG_LIMIT, "Enter an address of at most 40 characters."),
);

const LATIN_LETTERS: Record<string, string> = {
	ı: "i",
	đ: "d",
	Đ: "d",
	ð: "d",
	Ð: "d",
	ß: "ss",
	ẞ: "ss",
	ø: "o",
	Ø: "o",
	ł: "l",
	Ł: "l",
	æ: "ae",
	Æ: "ae",
	œ: "oe",
	Œ: "oe",
	þ: "th",
	Þ: "th",
};

/** The address a name would have, for someone who has not chosen one. */
export function slugFrom(name: string): string {
	return (
		name
			.normalize("NFKD")
			.replace(/\p{M}/gu, "")
			// Latin letters that do not come apart into a base letter and a mark: "Đặng" gave ang,
			// "Straße" stra-e. After the marks, so that "Ǿ" is an ø too.
			.replace(/[ıđĐðÐßẞøØłŁæÆœŒþÞ]/g, (letter) => LATIN_LETTERS[letter] ?? letter)
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.slice(0, SLUG_LIMIT)
			.replace(/^-+|-+$/g, "")
	);
}

export interface Resources {
	see: undefined;
	leave: undefined;
	rename: undefined;
	delete: undefined;
	invite: undefined;
	seeInvitations: undefined;
	cancelInvitation: undefined;
	manageApps: undefined;
	manageGroups: undefined;
	requireTwoFactor: undefined;
	changeRole: { role: string; to: WorkspaceRole };
	removeMember: { role: string };
}
export type WorkspaceAction = keyof Resources;

/** Someone's place in a workspace, or null for someone with none. */
export type Actor = { role: string } | null;

function isRole(role: string): role is WorkspaceRole {
	return (WORKSPACE_ROLES as readonly string[]).includes(role);
}

/**
 * Whether this person may do this. Rights are granted by name, so a role this build has not heard of
 * has none, and nothing here asks whether someone is a plain member.
 */
export function can<Action extends WorkspaceAction>(
	actor: Actor,
	action: Action,
	...[resource]: Resources[Action] extends undefined ? [] : [Resources[Action]]
): boolean {
	if (!actor || !isRole(actor.role)) return false;
	const owner = actor.role === "owner";
	const admin = owner || actor.role === "admin";
	switch (action as WorkspaceAction) {
		case "see":
		case "leave":
			return true;
		case "rename":
		case "invite":
		case "seeInvitations":
		case "cancelInvitation":
		case "manageApps":
		case "manageGroups":
		case "requireTwoFactor":
			return admin;
		case "delete":
			return owner;
		case "changeRole": {
			const change = resource as Resources["changeRole"];
			return admin && (owner || (change.role !== "owner" && change.to !== "owner"));
		}
		case "removeMember":
			return admin && (owner || (resource as Resources["removeMember"]).role !== "owner");
		default:
			return false;
	}
}

/** A role in words, for the pages and for email. One this build has not heard of stays as it is. */
export function roleName(role: string | null): string {
	switch (role) {
		case "owner":
			return "Owner";
		case "admin":
			return "Admin";
		// The table allows an invitation with none, and the plugin makes those members.
		case null:
		case "member":
			return "Member";
		default:
			return role;
	}
}

/** What the pages read: only what they show, whatever the tables hold. */
export interface WorkspaceSummary {
	id: string;
	name: string;
	slug: string;
	role: string;
}

/** An invitation as the person it is for sees it. */
export interface InvitationForYou {
	id: string;
	workspace: string;
	role: string | null;
	/** The address of whoever sent it, which they had to prove, unlike a name they can choose. */
	inviter: string | null;
}

export interface WorkspaceMember {
	id: string;
	name: string;
	email: string;
	role: string;
}

/** An invitation as a workspace's admins see it. */
export interface PendingInvitation {
	id: string;
	email: string;
	role: string | null;
	expiresAt: string | Date;
}

/** Where the link in an invitation's email leads: to signing in, and from there to the invitation. */
export function invitationPath({ id, email }: { id: string; email: string }): string {
	return `/login?${new URLSearchParams({ redirect: `/invitations/${id}`, email })}`;
}

/** An app as a workspace's admins see it. Its secret is shown once, and is not in here. */
export interface WorkspaceApp {
	clientId: string;
	name: string;
	redirectUris: string[];
	/** The groups it is narrowed to. With none, every member can use it. */
	groups: string[];
	/** How it sends its secret. The server's own list is `CLIENT_AUTH_METHODS`. */
	clientAuth: "client_secret_basic" | "client_secret_post";
	requirePkce: boolean;
	/** When it was added, in milliseconds. */
	addedAt: number | null;
	/**
	 * Who added it, which outlasts them: they may run its host, and so still reach the members who
	 * allowed it. Null for an app added before ID kept this; `name` is null once the account is gone.
	 */
	addedBy: { name: string | null; stillMember: boolean } | null;
}

/** A machine client as a workspace's admins see it. Its private key never reaches the server. */
export interface WorkspaceMachineClient {
	clientId: string;
	name: string;
	owner: { name: string | null; stillMember: boolean } | null;
	audiences: string[];
	scopes: string[];
	/** When it was added, in milliseconds. */
	createdAt: number | null;
}

/** A group as someone in the workspace sees it. A member is told only of the groups they are in. */
export interface WorkspaceGroup {
	id: string;
	name: string;
	/** The members in it, by `WorkspaceMember.id`. A plain member is told only of themselves. */
	members: string[];
}

export interface WorkspaceDetails {
	workspace: {
		id: string;
		name: string;
		slug: string;
		/** Whether its apps only admit people who signed in with a second factor. */
		requireTwoFactor: boolean;
	};
	/** Who is asking, and whether the session they ask with showed two factors. */
	you: { memberId: string; role: string; twoFactors: boolean };
	members: WorkspaceMember[];
	/** Empty for someone who may not see them. */
	invitations: PendingInvitation[];
	/** Whether someone here may send one, and this workspace's can go out at all. */
	mayInvite: boolean;
	/** Empty for someone who may not see them. */
	apps: WorkspaceApp[];
	machineClients: WorkspaceMachineClient[];
	groups: WorkspaceGroup[];
	/** Whether this deployment can sign people in to apps at all. */
	appsEnabled: boolean;
}

/** How many workspaces someone is in and how many invitations they have, for their account page. */
export function workspaceCounts(
	workspaces: number,
	invitations: number,
	t: Phrase = inEnglish,
): string {
	const belongs =
		workspaces === 0
			? t("You are in no workspaces yet.")
			: workspaces === 1
				? t("You are in 1 workspace.")
				: t("You are in {count} workspaces.", { count: workspaces });
	if (invitations === 0) return belongs;
	return invitations === 1
		? `${belongs} ${t("1 invitation is waiting for you.")}`
		: `${belongs} ${t("{count} invitations are waiting for you.", { count: invitations })}`;
}

const FAILURES: Record<string, string> = {
	ORGANIZATION_ALREADY_EXISTS: "That address is taken. Try another.",
	YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS:
		"You own as many workspaces as one person can. Delete one to make another.",
	USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: "That person is already a member.",
	ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: "This workspace has as many members as it can hold.",
	INVITATION_LIMIT_REACHED:
		"This workspace has as many open invitations as it can hold. Withdraw some first.",
	// The server writes this number with an English separator, which reads as a fraction elsewhere.
	THE_LIST_IS_FULL:
		"The list holds 5,000 entries. Remove some, or add a domain in place of its addresses.",
	SECOND_FACTOR_FIRST:
		"Sign in with a passkey, or with your password and a code from your authenticator, then try this again. As you are signed in now, this workspace's apps would turn you away too.",
	SESSION_NOT_FRESH: "You signed in a while ago. Sign out and sign in again, then try this again.",
	INVITATION_SENDER_CANNOT_INVITE:
		"This invitation no longer counts: the person who sent it can no longer invite to this workspace. Ask an owner or admin there to invite you again.",
};

/** Answers of the server that carry a value, by their English, and the words a page looks up for them. */
const ANSWERS_WITH_A_VALUE: [RegExp, string][] = [
	[
		/^An app can have at most (?<count>\d+) redirect URIs\.$/,
		"An app can have at most {count} redirect URIs.",
	],
	[/^Keep the note to (?<count>\d+) characters\.$/, "Keep the note to {count} characters."],
	[/^(?<uri>.+) is not a URL$/s, "{uri} is not a URL"],
	[/^(?<uri>.+) has a fragment$/s, "{uri} has a fragment"],
	[/^(?<uri>.+) holds a name or a password$/s, "{uri} holds a name or a password"],
	[/^(?<uri>.+) must use https$/s, "{uri} must use https"],
	[/^(?<uri>.+) has a host that ends in a dot$/s, "{uri} has a host that ends in a dot"],
	[
		/^Used by (?<apps>.+)\. Change who can use it first\.$/s,
		"Used by {apps}. Change who can use it first.",
	],
];

/**
 * What went wrong, in the page's language. The server and its library answer in English; an answer
 * with a value in it is found by its shape, and any other is looked up as it is, or shown as it came.
 */
export function sayFailure(failure: string, t: Phrase = inEnglish): string {
	for (const [shape, words] of ANSWERS_WITH_A_VALUE) {
		const values = shape.exec(failure)?.groups;
		if (values) return t(words, values);
	}
	return t(failure);
}

/** What to tell someone whose request failed. The plugin's own words speak of organizations. */
export function workspaceFailure(error: { code?: string | undefined; message?: string }): string {
	return (error.code && FAILURES[error.code]) || error.message || "Something went wrong";
}
