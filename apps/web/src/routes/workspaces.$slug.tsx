import { createFileRoute, Link, redirect, useHydrated, useRouter } from "@tanstack/react-router";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import * as v from "valibot";
import { useFocusBack } from "#/components/account-section";
import { InvitationLink } from "#/components/invitation-link";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { LiveButton } from "#/components/live-button";
import { Notice } from "#/components/notice";
import { Status } from "#/components/status";
import { Translated, useLocale } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { WorkspaceApps } from "#/components/workspace-apps";
import { WorkspaceGroups } from "#/components/workspace-groups";
import { authClient } from "#/lib/auth-client";
import { formatMoment } from "#/lib/dates";
import { ENTER_KEY, STEPPING_KEYS } from "#/lib/keys";
import { getLoginCopy } from "#/lib/login-copy";
import { carriesASignature } from "#/lib/oauth-flow";
import { requestOrNull } from "#/lib/request-failure";
import { sayWith, usePhrase, useSay } from "#/lib/say";
import { getAuthOptions, getSession } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";
import {
	can,
	holdsWords,
	INVITED_ROLES,
	roleName,
	sayFailure,
	WORKSPACE_ROLES,
	type WorkspaceDetails,
	type WorkspaceMember,
	type WorkspaceRole,
	workspaceFailure,
	workspaceName,
} from "#/lib/workspace";
import { deleteTakes } from "#/lib/workspace-delete";
import { type FirstWorkspaceRead, getWorkspaceDetails } from "#/lib/workspace-details";

export const Route = createFileRoute("/workspaces/$slug")({
	beforeLoad: async ({ params, search }) => {
		if (carriesASignature(search)) throw redirect({ to: "/workspaces/$slug", params });
		if (!(await getSession())) {
			throw redirect({ to: "/login", search: { redirect: `/workspaces/${params.slug}` } });
		}
	},
	loader: async ({ params }) => {
		const [options, copy, first] = await Promise.all([
			getAuthOptions(),
			getLoginCopy(),
			getWorkspaceDetails({ data: params.slug }),
		]);
		return { ...options, copy, first };
	},
	component: WorkspacePage,
});

/** A list of members longer than this gets a box to search it. */
const MEMBERS_WITHOUT_SEARCH = 20;

const SELECT =
	"h-9 rounded-md border border-input bg-background px-2 text-base shadow-sm focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 md:text-sm";

function stateOf(first: FirstWorkspaceRead): "ready" | "missing" | "failed" {
	return "details" in first ? "ready" : "missing" in first ? "missing" : "failed";
}

/** Sends a change, and returns what went wrong if it did. */
async function send(path: string, body: object): Promise<string | null> {
	try {
		const result = await authClient.$fetch(path, { method: "POST", body });
		return result.error ? workspaceFailure(result.error) : null;
	} catch (caught) {
		return caught instanceof Error ? caught.message : "Something went wrong";
	}
}

function WorkspacePage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<Workspace />
		</Translated>
	);
}

function Workspace() {
	const t = usePhrase();
	const locale = useLocale();
	// English is how the document is already marked.
	const lang = locale === "en" ? undefined : locale;
	const { slug } = Route.useParams();
	// The page arrives with what the workspace holds, read while it was made; a change reads it again.
	const { first } = Route.useLoaderData();
	const [details, setDetails] = useState<WorkspaceDetails | null>(
		"details" in first ? first.details : null,
	);
	const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">(stateOf(first));
	const legal = useLegalLinks();
	useDocumentTitle(details?.workspace.name ?? t("Workspace"));

	// Two reloads close together can answer out of order: only the last one asked is shown.
	const asked = useRef(0);
	const load = useCallback(async () => {
		const mine = ++asked.current;
		const result = await requestOrNull(
			authClient.$fetch<WorkspaceDetails>(`/workspaces/get?${new URLSearchParams({ slug })}`),
		);
		if (mine !== asked.current) return;
		if (!result) {
			setState("failed");
			return;
		}
		if (result.error) {
			setState(result.error.status === 404 ? "missing" : "failed");
			return;
		}
		setDetails(result.data);
		setState("ready");
	}, [slug]);

	// Another workspace's page, or the same one read again by the router: show what it read.
	useEffect(() => {
		asked.current += 1;
		setDetails("details" in first ? first.details : null);
		setState(stateOf(first));
	}, [first]);

	if (state === "missing") {
		return (
			<main lang={lang}>
				<Notice
					title={t("That workspace is not here")}
					action={
						<Button asChild variant="outline">
							<Link to="/workspaces">{t("Your workspaces")}</Link>
						</Button>
					}
				>
					{t("It does not exist, or you are not a member of it.")}
				</Notice>
			</main>
		);
	}

	return (
		<main lang={lang} className="mx-auto max-w-lg space-y-10 p-6 pt-24">
			<header className="space-y-1">
				<Link
					to="/workspaces"
					className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
				>
					{t("Workspaces")}
				</Link>
				<h1 className="text-xl font-semibold tracking-tight break-words">
					{details?.workspace.name ?? t("Workspace")}
				</h1>
			</header>

			{state === "failed" && (
				<p role="alert" className="text-sm text-destructive">
					{t("This workspace could not be loaded.")}
				</p>
			)}
			{state === "loading" && <p className="text-sm text-muted-foreground">{t("Loading…")}</p>}

			{details && (
				<>
					{can(details.you, "rename") && <RenameWorkspace details={details} reload={load} />}
					<Members details={details} reload={load} />
					{can(details.you, "invite") && <Invitations details={details} reload={load} />}
					{details.appsEnabled && <WorkspaceGroups details={details} reload={load} />}
					{details.appsEnabled && can(details.you, "manageApps") && (
						<WorkspaceApps details={details} reload={load} />
					)}
					{!details.appsEnabled && can(details.you, "manageApps") && <AppsOff />}
					{details.appsEnabled && can(details.you, "requireTwoFactor") && (
						<RequireTwoFactor details={details} reload={load} />
					)}
					<LeaveWorkspace details={details} />
					{can(details.you, "delete") && <DeleteWorkspace details={details} />}
				</>
			)}

			<LegalLinks links={legal} />
		</main>
	);
}

interface SectionProps {
	details: WorkspaceDetails;
	reload: () => Promise<void>;
}

/** Says why there is nowhere to add an app, and who can change that. */
function AppsOff() {
	const t = usePhrase();
	return (
		<section aria-labelledby="apps-off-heading" className="space-y-3">
			<h2 id="apps-off-heading" className="text-sm font-semibold">
				{t("Apps")}
			</h2>
			<p className="text-sm text-muted-foreground">
				{t(
					"Apps are off on this server. The person who runs it can turn them on by setting BETTER_AUTH_URL and OIDC_PAIRWISE_SECRET.",
				)}
			</p>
		</section>
	);
}

function RenameWorkspace({ details, reload }: SectionProps) {
	const t = usePhrase();
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);
	const [pending, setPending] = useState(false);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const name = String(new FormData(event.currentTarget).get("name")).trim();
		setError(null);
		setSaved(false);
		const refused = v.safeParse(workspaceName, name).issues;
		if (refused) {
			setError(refused[0]?.message ?? "Check the name.");
			return;
		}
		setPending(true);
		const failure = await send("/organization/update", {
			organizationId: details.workspace.id,
			data: { name },
		});
		setPending(false);
		if (failure) {
			setError(failure);
			return;
		}
		setSaved(true);
		await reload();
	}

	return (
		<section aria-labelledby="name-heading" className="space-y-4">
			<h2 id="name-heading" className="text-sm font-semibold">
				{t("Name")}
			</h2>
			<form onSubmit={onSubmit} className="space-y-4 rounded-lg border p-4">
				<div className="space-y-2">
					<Label htmlFor="workspace-name">{t("Workspace name")}</Label>
					<Input
						id="workspace-name"
						name="name"
						maxLength={60}
						defaultValue={details.workspace.name}
						required
					/>
				</div>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				<Status shown={saved} className="text-sm text-muted-foreground">
					{t("Saved.")}
				</Status>
				<LiveButton type="submit" variant="outline" size="sm" pending={pending}>
					{t("Save")}
				</LiveButton>
			</form>
		</section>
	);
}

function Members({ details, reload }: SectionProps) {
	const t = usePhrase();
	const [error, setError] = useState<string | null>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const [search, setSearch] = useState("");
	const searchable = details.members.length > MEMBERS_WITHOUT_SEARCH;
	// Without the box, words typed before the list got shorter hide nobody.
	const words = searchable ? search.trim() : "";
	const shown = details.members.filter(({ name, email }) => holdsWords(words, [name, email]));

	async function run(path: string, body: object) {
		setError(null);
		const failure = await send(path, { organizationId: details.workspace.id, ...body });
		if (failure) setError(failure);
		await reload();
		// The row, and the button that had the focus, are gone: the list's heading takes it.
		if (!failure && path === "/organization/remove-member") heading.current?.focus();
	}

	return (
		<section aria-labelledby="members-heading" className="space-y-4">
			<h2
				id="members-heading"
				ref={heading}
				tabIndex={-1}
				className="text-sm font-semibold focus-visible:outline-none"
			>
				{t("Members")}
			</h2>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{sayFailure(error, t)}
				</p>
			)}
			{searchable && (
				<div className="space-y-2">
					<Label htmlFor="member-search">{t("Search the list")}</Label>
					<Input
						id="member-search"
						type="search"
						autoComplete="off"
						value={search}
						onChange={(event) => setSearch(event.target.value)}
					/>
					<p role="status" className="text-xs text-muted-foreground">
						{words &&
							t("{matching} of {total} on the list", {
								matching: shown.length,
								total: details.members.length,
							})}
					</p>
				</div>
			)}
			{shown.length > 0 && (
				<ul className="divide-y rounded-lg border text-sm">
					{shown.map((member) => (
						<MemberRow key={member.id} member={member} details={details} run={run} />
					))}
				</ul>
			)}
		</section>
	);
}

function MemberRow({
	member,
	details,
	run,
}: {
	member: WorkspaceMember;
	details: WorkspaceDetails;
	run: (path: string, body: object) => Promise<void>;
}) {
	const t = usePhrase();
	const { you } = details;
	const [askingToRemove, setAskingToRemove] = useState(false);
	const removeButton = useFocusBack<HTMLButtonElement>(askingToRemove);
	const isYou = member.id === you.memberId;
	const owners = details.members.filter(({ role }) => role === "owner").length;
	// Stepping down cannot be taken back by the person who does it, so it is on offer only for handing
	// over to another owner. Someone who wants out can leave.
	const mayChange = !isYou || (member.role === "owner" && owners > 1);
	const roles = WORKSPACE_ROLES.filter(
		(to) => to === member.role || (mayChange && can(you, "changeRole", { role: member.role, to })),
	);
	const canRemove = !isYou && can(you, "removeMember", { role: member.role });
	// Arrow keys on a closed select change its value at each press (Windows browsers): such a change
	// waits for Enter or for leaving the select, so passing over a role doesn't give it. A pick with the
	// mouse, or Enter in the open list, is saved at once as before.
	const [draft, setDraft] = useState<WorkspaceRole | null>(null);
	const stepping = useRef(false);
	// While a change is on its way the row shows the role picked, not the old one, and takes no
	// second press: the answer and the list read again can take a few seconds.
	const [busy, setBusy] = useState(false);
	const changeRole = async (role: WorkspaceRole) => {
		if (busy) return;
		if (role === member.role) {
			setDraft(null);
			return;
		}
		setDraft(role);
		setBusy(true);
		try {
			await run("/organization/update-member-role", { memberId: member.id, role });
		} finally {
			setDraft(null);
			setBusy(false);
		}
	};
	const remove = async () => {
		if (busy) return;
		setBusy(true);
		try {
			await run("/organization/remove-member", { memberIdOrEmail: member.id });
		} finally {
			setBusy(false);
		}
	};

	return (
		<li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
			<div className="min-w-0">
				<p className="font-medium break-words">
					{member.name}
					{isYou && <span className="font-normal text-muted-foreground"> {t("(you)")}</span>}
				</p>
				<p className="break-all text-xs text-muted-foreground">{member.email}</p>
			</div>
			<div className="flex shrink-0 items-center gap-2">
				{roles.length > 1 ? (
					<select
						aria-label={t("Role of {name}", { name: member.name })}
						className={SELECT}
						value={draft ?? member.role}
						aria-busy={busy || undefined}
						onKeyDown={(event) => {
							if (busy) return;
							if (STEPPING_KEYS.has(event.key)) stepping.current = true;
							else if (event.key === ENTER_KEY && draft) {
								event.preventDefault();
								void changeRole(draft);
							}
						}}
						onChange={(event) => {
							if (busy) return;
							const role = event.target.value as WorkspaceRole;
							if (stepping.current) {
								stepping.current = false;
								setDraft(role);
							} else void changeRole(role);
						}}
						onBlur={() => {
							stepping.current = false;
							if (draft && !busy) void changeRole(draft);
						}}
					>
						{roles.map((role) => (
							<option key={role} value={role}>
								{t(roleName(role))}
							</option>
						))}
					</select>
				) : (
					<span className="text-xs text-muted-foreground">{t(roleName(member.role))}</span>
				)}
				{canRemove &&
					(askingToRemove ? (
						<>
							<Button
								variant="destructive"
								size="sm"
								aria-label={t("Yes, remove {name}", { name: member.name })}
								aria-disabled={busy || undefined}
								onClick={() => void remove()}
							>
								{t("Yes, remove")}
							</Button>
							<Button
								variant="ghost"
								size="sm"
								// The question takes the place of the button that had the focus.
								autoFocus
								onClick={() => setAskingToRemove(false)}
							>
								{t("Keep")}
							</Button>
						</>
					) : (
						<Button
							ref={removeButton}
							variant="ghost"
							size="sm"
							aria-label={t("Remove {name}", { name: member.name })}
							onClick={() => setAskingToRemove(true)}
						>
							{t("Remove")}
						</Button>
					))}
			</div>
		</li>
	);
}

function Invitations({ details, reload }: SectionProps) {
	const t = usePhrase();
	const hydrated = useHydrated();
	const locale = useLocale();
	const { email: canSendEmail } = Route.useLoaderData();
	const [error, setError] = useState<string | null>(null);
	const [sent, setSent] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const formElement = event.currentTarget;
		const form = new FormData(formElement);
		const email = String(form.get("email")).trim();
		setPending(true);
		setError(null);
		setSent(null);
		const failure = await send("/organization/invite-member", {
			organizationId: details.workspace.id,
			email,
			role: String(form.get("role")),
		});
		setPending(false);
		if (failure) {
			setError(failure);
			return;
		}
		setSent(
			canSendEmail
				? t(
						"{email} is invited. If the email with the link does not arrive, copy the link below and send it yourself.",
						{ email },
					)
				: t(
						"{email} is invited. Tell them yourself: this server does not send email. It waits for them under Workspaces once they have an account here, which only the person who runs this server can give them.",
						{ email },
					),
		);
		formElement.reset();
		await reload();
	}

	async function withdraw(invitationId: string) {
		setError(null);
		setSent(null);
		const failure = await send("/organization/cancel-invitation", { invitationId });
		if (failure) setError(failure);
		await reload();
	}

	return (
		<section aria-labelledby="invite-heading" className="space-y-4">
			<h2 id="invite-heading" className="text-sm font-semibold">
				{t("Invite someone")}
			</h2>
			{!details.mayInvite && (
				<p className="text-sm text-muted-foreground">
					{t(
						"Sign-up is closed on this server, and the person who runs it is not an admin of this workspace, so it cannot invite anyone for now.",
					)}
					{details.invitations.length > 0 &&
						` ${t("Its open invitations no longer allow a new account. People who have one can still join.")}`}
				</p>
			)}
			<form
				onSubmit={onSubmit}
				hidden={!details.mayInvite}
				className="space-y-4 rounded-lg border p-4"
			>
				<div className="space-y-2">
					<Label htmlFor="invite-email">{t("Their email")}</Label>
					<Input id="invite-email" name="email" type="email" autoComplete="off" required />
				</div>
				<div className="space-y-2">
					<Label htmlFor="invite-role">{t("Role")}</Label>
					<select id="invite-role" name="role" defaultValue="member" className={`${SELECT} w-full`}>
						{INVITED_ROLES.map((role) => (
							<option key={role} value={role}>
								{t(roleName(role))}
							</option>
						))}
					</select>
				</div>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				<Status shown={Boolean(sent)} className="text-sm break-words text-muted-foreground">
					{sent}
				</Status>
				<LiveButton type="submit" variant="outline" size="sm" pending={pending}>
					{canSendEmail ? t("Send invitation") : t("Invite")}
				</LiveButton>
			</form>

			{details.invitations.length > 0 && (
				<ul aria-label={t("Open invitations")} className="divide-y rounded-lg border text-sm">
					{details.invitations.map((invitation) => (
						<li
							key={invitation.id}
							className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
						>
							<div className="min-w-0">
								<p className="font-medium break-all">{invitation.email}</p>
								<p className="text-xs text-muted-foreground">
									{t("{role}, until {day}", {
										role: t(roleName(invitation.role)),
										day: formatMoment(invitation.expiresAt, locale),
									})}
								</p>
							</div>
							{/* The link names this page's address, which only the browser knows. */}
							{hydrated && canSendEmail && details.mayInvite && (
								<InvitationLink invitation={invitation} origin={window.location.origin} />
							)}
							<Button
								variant="ghost"
								size="sm"
								className="shrink-0"
								aria-label={t("Withdraw the invitation to {email}", { email: invitation.email })}
								onClick={() => withdraw(invitation.id)}
							>
								{t("Withdraw")}
							</Button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

/**
 * Whether this workspace's apps only admit people who signed in with a second factor. The server
 * decides, and refuses an admin whose own session would not pass. This says so first, so that nobody
 * finds out by being turned away from their own apps.
 */
function RequireTwoFactor({ details, reload }: SectionProps) {
	const t = usePhrase();
	const say = useSay();
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const { requireTwoFactor: required } = details.workspace;
	const { twoFactors } = details.you;

	async function change() {
		setPending(true);
		setError(null);
		const failure = await send("/workspaces/require-two-factor", {
			organizationId: details.workspace.id,
			required: !required,
		});
		if (failure) setError(failure);
		try {
			await reload();
		} finally {
			setPending(false);
		}
	}

	return (
		<section aria-labelledby="two-factor-heading" className="space-y-4">
			<h2 id="two-factor-heading" className="text-sm font-semibold">
				{t("Two-factor sign-in")}
			</h2>
			<div className="space-y-4 rounded-lg border p-4">
				<p role="status" className="text-sm font-medium">
					{required
						? t(
								"Required: this workspace's apps only admit people who signed in with a second factor.",
							)
						: t("Not required: any way of signing in gets a member into this workspace's apps.")}
				</p>
				<div className="space-y-2 text-sm text-muted-foreground">
					<p>
						{t(
							"A passkey counts, and so does a password followed by a code from an authenticator app or a recovery code. Signing in with GitHub does not count by itself, because this server cannot see whether GitHub asked for a second factor.",
						)}
					</p>
					<p>
						{required
							? t("Turning it off lets a password alone back in.")
							: t(
									"Once it is on, members signed in any other way are asked to sign in again before they reach an app, and an app stays signed in only for as long as the sign-in behind it lasts here.",
								)}
					</p>
					{!twoFactors && (
						<p>
							{t(
								"You are signed in without a second factor yourself, so you cannot change this now:",
							)}{" "}
							{required
								? t("whoever holds a session like this one must not be able to turn it off.")
								: t("these apps would turn you away too.")}{" "}
							{sayWith(
								say,
								"Sign in with a passkey, or with your password and a code, and come back. You can set either up on {link}.",
								{
									link: (
										<Link
											to="/account"
											className="underline underline-offset-4 hover:text-foreground"
										>
											{t("your account page")}
										</Link>
									),
								},
							)}
						</p>
					)}
				</div>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				<LiveButton
					variant="outline"
					size="sm"
					pending={pending}
					disabled={!twoFactors}
					onClick={change}
				>
					{required ? t("Stop requiring it") : t("Require two-factor sign-in")}
				</LiveButton>
			</div>
		</section>
	);
}

function LeaveWorkspace({ details }: { details: WorkspaceDetails }) {
	const t = usePhrase();
	const router = useRouter();
	const [asked, setAsked] = useState(false);
	const opener = useFocusBack<HTMLButtonElement>(asked);
	const [error, setError] = useState<string | null>(null);

	async function leave() {
		setError(null);
		const failure = await send("/organization/leave", { organizationId: details.workspace.id });
		if (failure) {
			setError(failure);
			setAsked(false);
			return;
		}
		await router.navigate({ to: "/workspaces" });
	}

	return (
		<section aria-labelledby="leave-heading" className="space-y-3">
			<h2 id="leave-heading" className="text-sm font-semibold">
				{t("Leave this workspace")}
			</h2>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{sayFailure(error, t)}
				</p>
			)}
			{asked ? (
				<div className="flex flex-wrap gap-2">
					<Button
						variant="destructive"
						size="sm"
						aria-label={t("Yes, leave {name}", { name: details.workspace.name })}
						onClick={leave}
					>
						{t("Yes, leave")}
					</Button>
					<Button variant="ghost" size="sm" autoFocus onClick={() => setAsked(false)}>
						{t("Stay")}
					</Button>
				</div>
			) : (
				<Button ref={opener} variant="outline" size="sm" onClick={() => setAsked(true)}>
					{t("Leave")}
				</Button>
			)}
		</section>
	);
}

function DeleteWorkspace({ details }: { details: WorkspaceDetails }) {
	const t = usePhrase();
	const router = useRouter();
	const [typed, setTyped] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const { name, id } = details.workspace;

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setPending(true);
		setError(null);
		const failure = await send("/organization/delete", { organizationId: id });
		if (failure) {
			setPending(false);
			setError(failure);
			return;
		}
		await router.navigate({ to: "/workspaces" });
	}

	return (
		<section aria-labelledby="delete-heading" className="space-y-4">
			<h2 id="delete-heading" className="text-sm font-semibold">
				{t("Delete this workspace")}
			</h2>
			<form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-destructive/40 p-4">
				<p className="text-sm text-muted-foreground">
					{t(
						"This cannot be undone. Everyone loses their place in it, and its open invitations stop working.",
					)}{" "}
					{deleteTakes(details, t)}
				</p>
				<div className="space-y-2">
					<Label htmlFor="delete-confirm">{t("Type its name to confirm")}</Label>
					<Input
						id="delete-confirm"
						value={typed}
						onChange={(event) => setTyped(event.target.value)}
						autoComplete="off"
					/>
				</div>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				<LiveButton
					type="submit"
					variant="destructive"
					size="sm"
					pending={pending}
					disabled={typed !== name}
				>
					{t("Delete workspace")}
				</LiveButton>
			</form>
		</section>
	);
}
