import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import * as v from "valibot";
import { AuthPage } from "#/components/auth-page";
import { failureMessage } from "#/components/expired-link";
import { LiveButton } from "#/components/live-button";
import { Translated } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { getSecondFactorAsked } from "#/lib/oauth-app";
import { flowSearch, inFlow, onItsWay, signInAgainHref } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { sayText, sayWith, useSay } from "#/lib/say";
import { looseSearchObject, optionalOrDropped } from "#/lib/schema";
import { getSession } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";

/**
 * Where a member ends up when their workspace asks for two-factor sign-in and they signed in with
 * less. Unlike `/no-access`, there is something they can do, so this says what counts and leads to
 * it. Like that page it keeps nobody out: the check runs at authorization and again at every token.
 */
export const Route = createFileRoute("/second-factor")({
	validateSearch: looseSearchObject({
		client_id: optionalOrDropped(v.pipe(v.string(), v.maxCodePoints(200))),
		redirect_uri: optionalOrDropped(v.string()),
	}),
	beforeLoad: async ({ search }) => {
		const session = await getSession();
		if (!session) throw redirect({ to: "/login", search: flowSearch(search) });
		return { session };
	},
	loaderDeps: ({ search }) => ({ clientId: search.client_id }),
	loader: async ({ deps, location }) => {
		const asked = deps.clientId ? await getSecondFactorAsked({ data: deps.clientId }) : null;
		// Not someone this app would admit, or a workspace that asks for nothing: the page that names
		// no app is the one for them, and it is the same page, so neither can be told from the other.
		if (!asked) throw redirect({ to: "/no-access", search: flowSearch(location.search) });
		return { asked, copy: await getLoginCopy() };
	},
	component: SecondFactorPage,
});

function SecondFactorPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<SecondFactor />
		</Translated>
	);
}

function SecondFactor() {
	const say = useSay();
	const { session } = Route.useRouteContext();
	const search = Route.useSearch();
	const { asked } = Route.useLoaderData();
	const [error, setError] = useState<ReactNode>(null);
	const [pending, setPending] = useState(false);
	const flow = inFlow(search);
	const app = asked.app ?? sayText(say, "this app");
	const workspace = asked.workspace;
	const host =
		search.redirect_uri && URL.canParse(search.redirect_uri)
			? new URL(search.redirect_uri).host
			: null;
	useDocumentTitle(sayText(say, "Two-factor sign-in needed"));

	/** Sends an answer to the provider, which says where to go next. */
	async function tell(path: string, body: object) {
		setPending(true);
		setError(null);
		const result = await requestOrNull(authClient.$fetch(path, { method: "POST", body }));
		if (!result) {
			setPending(false);
			setError(REQUEST_NOT_SENT);
			return;
		}
		if (onItsWay(result.data)) return;
		setPending(false);
		setError(failureMessage(result.error ?? {}, search));
	}

	if (!asked.owed) {
		return (
			<AuthPage
				title="You are signed in with two factors"
				description={sayWith(
					say,
					"{workspace} asks for that before anyone uses {app}, and you have done it.",
					{
						workspace,
						app,
					},
				)}
			>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{say(error)}
					</p>
				)}
				{flow ? (
					<LiveButton
						className="w-full"
						disabled={pending}
						// Runs the check again, which is what decides.
						onClick={() => tell("/oauth2/continue", { postLogin: true })}
					>
						{sayWith(say, "Continue to {app}", { app })}
					</LiveButton>
				) : (
					<p className="text-sm text-muted-foreground">
						{sayWith(say, "Go back to {app} and sign in again.", { app })}
					</p>
				)}
			</AuthPage>
		);
	}

	return (
		<AuthPage
			title="Two-factor sign-in needed"
			description={
				<>
					{sayWith(
						say,
						"{workspace} asks everyone to sign in with a second factor before using {app}.",
						{ workspace, app },
					)}{" "}
					{sayWith(say, "{email} is signed in without one.", {
						email: <span className="text-foreground">{session.user.email}</span>,
					})}
				</>
			}
		>
			<div className="space-y-2 text-sm text-muted-foreground">
				<p>
					{say(
						"A passkey counts. So does your password followed by a code from an authenticator app, or by a recovery code.",
					)}
				</p>
				<p>
					{say(
						"Signing in with GitHub does not count by itself, even if GitHub asked you for a code: this server cannot see whether it did.",
					)}
				</p>
				{asked.ready ? (
					<p>{say("You have one of these set up, so sign in again with it.")}</p>
				) : (
					<p>
						{sayWith(
							say,
							asked.hasPassword
								? "You have neither yet. On your account page, add a passkey or turn on two-factor sign-in. Then sign in to {app} again."
								: "You have neither yet. On your account page, add a passkey, or choose a password and then turn on two-factor sign-in. Then sign in to {app} again.",
							{ app },
						)}
					</p>
				)}
			</div>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{say(error)}
				</p>
			)}
			<div className="space-y-3">
				{asked.ready && flow ? (
					<Button asChild className="w-full">
						{/* Not a router link: the provider answers this, and asks them to sign in again. */}
						<a href={signInAgainHref(search)}>{say("Sign in again")}</a>
					</Button>
				) : (
					<Button asChild className="w-full">
						<Link to="/account">{say("Go to your account")}</Link>
					</Button>
				)}
				{flow && host && (
					<LiveButton
						variant="outline"
						className="w-full"
						disabled={pending}
						// Tells the app that nobody signed in, which is the one answer it can act on.
						onClick={() => tell("/oauth2/consent", { accept: false })}
					>
						{sayWith(say, "Back to {host}", { host })}
					</LiveButton>
				)}
			</div>
			{asked.ready && (
				<p className="text-center text-sm text-muted-foreground">
					<Link to="/account" className="underline-offset-4 hover:text-foreground hover:underline">
						{say("Go to your account")}
					</Link>
				</p>
			)}
		</AuthPage>
	);
}
