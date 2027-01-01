import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AuthPage } from "#/components/auth-page";
import { LiveButton } from "#/components/live-button";
import { Translated } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { carriesASignature } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { sayText, sayWith, useSay } from "#/lib/say";
import { getSession } from "#/lib/session";
import { loadAfresh } from "#/lib/session-end";
import { useDocumentTitle } from "#/lib/title";
import { type InvitationForYou, roleName, workspaceFailure } from "#/lib/workspace";

/**
 * One invitation, for the person it is for. Someone signed in with another address sees what anyone
 * sees of an invitation that does not exist, which is why this page has to say whose account it is.
 */
export const Route = createFileRoute("/invitations/$id")({
	beforeLoad: async ({ params, search }) => {
		if (carriesASignature(search)) throw redirect({ to: "/invitations/$id", params });
		const session = await getSession();
		if (!session) {
			throw redirect({ to: "/login", search: { redirect: `/invitations/${params.id}` } });
		}
		return { email: session.user.email };
	},
	loader: () => getLoginCopy(),
	component: InvitationPage,
});

function InvitationPage() {
	return (
		<Translated copy={Route.useLoaderData()}>
			<Invitation />
		</Translated>
	);
}

function Invitation() {
	const say = useSay();
	const { id } = Route.useParams();
	const { email } = Route.useRouteContext();
	const router = useRouter();
	const [invitation, setInvitation] = useState<InvitationForYou | null>(null);
	const [state, setState] = useState<"loading" | "ready" | "missing" | "stale" | "failed">(
		"loading",
	);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	useDocumentTitle(sayText(say, "Invitation"));

	useEffect(() => {
		authClient
			.$fetch<InvitationForYou>(`/workspaces/invitation?${new URLSearchParams({ id })}`)
			.then((result) => {
				if (result.error) {
					// One whose sender can no longer invite cannot be taken, and says why. Declining still works.
					const { code } = result.error as { code?: string };
					if (code === "INVITATION_SENDER_CANNOT_INVITE") {
						setError(workspaceFailure({ code }));
						setState("stale");
						return;
					}
					setState(result.error.status === 404 ? "missing" : "failed");
					return;
				}
				setInvitation(result.data);
				setState("ready");
			})
			.catch(() => setState("failed"));
	}, [id]);

	/** Signs out and asks for the other account, which comes back here. */
	async function switchAccount() {
		setPending(true);
		setError(null);
		const result = await requestOrNull(authClient.signOut());
		// Refused or not answered, the session is still open: say so and stay.
		if (!result || result.error) {
			setPending(false);
			setError(REQUEST_NOT_SENT);
			return;
		}
		loadAfresh(`/login?redirect=${encodeURIComponent(`/invitations/${id}`)}`);
	}

	async function answer(path: string) {
		setPending(true);
		setError(null);
		const result = await requestOrNull(
			authClient.$fetch(path, { method: "POST", body: { invitationId: id } }),
		);
		if (!result) {
			setPending(false);
			setError(REQUEST_NOT_SENT);
			return;
		}
		if (result.error) {
			setPending(false);
			setError(workspaceFailure(result.error));
			return;
		}
		await router.navigate({ to: "/workspaces" });
	}

	if (state === "missing") {
		return (
			<AuthPage
				title="That invitation is not here"
				description={sayWith(
					say,
					"It may have expired or been withdrawn, or you have already answered it, or it may be for another address. You are signed in as {email}.",
					{ email: <span className="break-all text-foreground">{email}</span> },
				)}
			>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{say(error)}
					</p>
				)}
				<LiveButton className="w-full" disabled={pending} onClick={switchAccount}>
					{say("Use another account")}
				</LiveButton>
				<Button asChild variant="outline" className="w-full">
					<Link to="/workspaces">{say("Your workspaces")}</Link>
				</Button>
			</AuthPage>
		);
	}

	if (state === "stale") {
		return (
			<AuthPage title="Invitation">
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{say(error)}
					</p>
				)}
				<div className="flex flex-wrap gap-2">
					<Button asChild variant="outline">
						<Link to="/workspaces">{say("Your workspaces")}</Link>
					</Button>
					<LiveButton
						variant="ghost"
						disabled={pending}
						onClick={() => answer("/organization/reject-invitation")}
					>
						{say("Decline")}
					</LiveButton>
				</div>
			</AuthPage>
		);
	}

	if (state !== "ready" || !invitation) {
		return (
			<AuthPage title="Invitation">
				{state === "failed" ? (
					<p role="alert" className="text-sm text-destructive">
						{say("This invitation could not be loaded.")}
					</p>
				) : (
					<p className="text-sm text-muted-foreground">{say("Loading…")}</p>
				)}
			</AuthPage>
		);
	}

	return (
		<AuthPage
			title="You have been invited"
			description={sayWith(
				say,
				invitation.inviter
					? "{inviter} invited you to a workspace, as {role}."
					: "Someone invited you to a workspace, as {role}.",
				{
					inviter: <span className="break-all text-foreground">{invitation.inviter}</span>,
					role: say(roleName(invitation.role).toLowerCase()),
				},
			)}
		>
			<p className="rounded-lg border p-4 text-sm font-medium break-words">
				{invitation.workspace}
			</p>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{say(error)}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				<LiveButton disabled={pending} onClick={() => answer("/organization/accept-invitation")}>
					{say("Join workspace")}
				</LiveButton>
				<LiveButton
					variant="ghost"
					disabled={pending}
					onClick={() => answer("/organization/reject-invitation")}
				>
					{say("Decline")}
				</LiveButton>
			</div>
		</AuthPage>
	);
}
