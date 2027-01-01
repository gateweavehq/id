import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AuthPage } from "#/components/auth-page";
import { NewAccountForm } from "#/components/new-account-form";
import { Translated } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { carriesASignature } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { sayText, sayWith, useSay } from "#/lib/say";
import { getSession } from "#/lib/session";
import { forgetLoadedPages } from "#/lib/session-end";
import { useDocumentTitle } from "#/lib/title";

/**
 * Where an invitation from whoever runs this server leads. The token is in the part of the address after
 * the #, which a browser sends to nobody, so this reads it here rather than on the server.
 */
export const Route = createFileRoute("/join")({
	beforeLoad: ({ search }) => {
		if (carriesASignature(search)) throw redirect({ to: "/join" });
	},
	loader: async () => {
		const [session, copy] = await Promise.all([getSession(), getLoginCopy()]);
		return { session, copy };
	},
	component: JoinPage,
});

type Invitation =
	| { status: "reading" }
	| { status: "gone" }
	| { status: "failed"; message: string }
	| { status: "ready"; token: string; email: string };

function JoinPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<Join />
		</Translated>
	);
}

function Join() {
	const { session } = Route.useLoaderData();
	const say = useSay();
	const router = useRouter();
	const [invitation, setInvitation] = useState<Invitation>({ status: "reading" });
	const [signOutFailed, setSignOutFailed] = useState(false);
	useDocumentTitle(sayText(say, "Make your account"));

	useEffect(() => {
		const token = window.location.hash.slice(1);
		if (!token) {
			setInvitation({ status: "gone" });
			return;
		}
		void requestOrNull(
			authClient.$fetch<{ email: string }>("/deployment/invitations/read", {
				method: "POST",
				body: { token },
			}),
		).then((result) => {
			if (!result) setInvitation({ status: "failed", message: REQUEST_NOT_SENT });
			else if (result.data) {
				setInvitation({ status: "ready", token, email: result.data.email });
			} else if (result.error.status === 404) setInvitation({ status: "gone" });
			else {
				setInvitation({
					status: "failed",
					message: result.error.message ?? "Your invitation could not be read. Try again.",
				});
			}
		});
	}, []);

	if (session) {
		return (
			<AuthPage
				title="You are signed in"
				description={sayWith(
					say,
					"You are signed in as {email}. Sign out to use this invitation.",
					{
						email: <span className="text-foreground">{session.user.email}</span>,
					},
				)}
			>
				<Button
					className="w-full"
					onClick={async () => {
						setSignOutFailed(false);
						const result = await requestOrNull(authClient.signOut());
						// Refused or not answered, the session is still open: say so and stay.
						if (!result || result.error) {
							setSignOutFailed(true);
							return;
						}
						// The page stays, with the invitation in its address.
						forgetLoadedPages(router);
						await router.invalidate();
					}}
				>
					{say("Sign out")}
				</Button>
				{signOutFailed && (
					<p role="alert" className="text-sm text-destructive">
						{say(REQUEST_NOT_SENT)}
					</p>
				)}
			</AuthPage>
		);
	}

	if (invitation.status === "reading") {
		return (
			<AuthPage title="Make your account">
				<p className="text-sm text-muted-foreground">{say("Reading your invitation…")}</p>
			</AuthPage>
		);
	}

	if (invitation.status === "failed") {
		return (
			<AuthPage title="Make your account">
				<p role="alert" className="text-sm text-destructive">
					{say(invitation.message)}
				</p>
			</AuthPage>
		);
	}

	if (invitation.status === "gone") {
		return (
			<AuthPage
				title="This invitation does not work"
				description="It may have expired or been used. Ask whoever runs this server for another."
			>
				<p className="text-center text-sm text-muted-foreground">
					{say("Already have an account?")}{" "}
					<Link
						to="/login"
						className="font-medium text-foreground underline-offset-4 hover:underline"
					>
						{say("Sign in")}
					</Link>
				</p>
			</AuthPage>
		);
	}

	const { token, email } = invitation;
	return (
		<AuthPage
			agreeing
			title="Make your account"
			description={sayWith(
				say,
				"For {email}. You will sign in with this address and the password you choose.",
				{ email: <span className="text-foreground">{email}</span> },
			)}
		>
			<NewAccountForm
				action="Make my account"
				submit={async ({ name, newPassword }) => {
					const result = await authClient.$fetch("/deployment/invitations/accept", {
						method: "POST",
						body: { token, name, newPassword },
					});
					if (result.error) return result.error.message ?? "Something went wrong";
					await router.navigate({ to: "/workspaces" });
					return null;
				}}
			/>
		</AuthPage>
	);
}
