import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import * as v from "valibot";
import { AuthPage } from "#/components/auth-page";
import { failureMessage } from "#/components/expired-link";
import { LiveButton } from "#/components/live-button";
import { authClient } from "#/lib/auth-client";
import { getAppToAllow, getSecondFactorAsked } from "#/lib/oauth-app";
import { flowSearch, inFlow, onItsWay, restartHref } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { looseSearchObject, optionalOrDropped } from "#/lib/schema";
import { getSession } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";

/**
 * Where someone ends up when the check for who may sign in refuses them. The check runs again at
 * every token, so nothing here is what keeps them out: this page is only the explanation.
 */
export const Route = createFileRoute("/no-access")({
	validateSearch: looseSearchObject({
		client_id: optionalOrDropped(v.pipe(v.string(), v.maxCodePoints(200))),
		redirect_uri: optionalOrDropped(v.string()),
	}),
	beforeLoad: async ({ search }) => {
		const session = await getSession();
		if (!session) throw redirect({ to: "/login", search: flowSearch(search) });
		// Someone who belongs and only lacks the second factor their workspace asks for has a page of
		// their own, since there is something they can do. The provider knows one page for a refusal.
		const asked = search.client_id ? await getSecondFactorAsked({ data: search.client_id }) : null;
		if (asked?.owed) throw redirect({ to: "/second-factor", search: flowSearch(search) });
		return { session };
	},
	loaderDeps: ({ search }) => ({ clientId: search.client_id }),
	loader: ({ deps }) => (deps.clientId ? getAppToAllow({ data: deps.clientId }) : null),
	component: NoAccessPage,
});

function NoAccessPage() {
	const { session } = Route.useRouteContext();
	const search = Route.useSearch();
	// Nothing of an app someone may not know about, and no way there. An app everyone can use is ours.
	const known = Route.useLoaderData();
	const [error, setError] = useState<ReactNode>(null);
	const [pending, setPending] = useState(false);
	const flow = inFlow(search);
	const host =
		search.redirect_uri && URL.canParse(search.redirect_uri)
			? new URL(search.redirect_uri).host
			: null;
	useDocumentTitle("No access");

	async function onUseAnotherAccount() {
		setPending(true);
		const next = flow ? restartHref(search) : "/login";
		// The auth client would send the signed query along with signing out too, and the provider would
		// refuse it once it has run out, leaving someone unable to leave this page.
		const address = window.location.href;
		window.history.replaceState(null, "", window.location.pathname);
		const signedOut = await requestOrNull(authClient.signOut());
		if (!signedOut || signedOut.error) {
			window.history.replaceState(null, "", address);
			setPending(false);
			setError(REQUEST_NOT_SENT);
			return;
		}
		window.location.assign(next);
	}

	/** Tells the app that nobody signed in, which is the one answer it can act on. */
	async function onGoBack() {
		setPending(true);
		setError(null);
		const result = await requestOrNull(
			authClient.$fetch("/oauth2/consent", {
				method: "POST",
				body: { accept: false },
			}),
		);
		if (!result) {
			setPending(false);
			setError(REQUEST_NOT_SENT);
			return;
		}
		if (onItsWay(result.data)) return;
		setPending(false);
		setError(failureMessage(result.error ?? {}, search));
	}

	return (
		<AuthPage
			title="You do not have access"
			description={
				<>
					<span className="text-foreground">{session.user.email}</span> cannot use this app. If it
					should, ask whoever runs the app.
				</>
			}
		>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			<div className="space-y-3">
				<LiveButton className="w-full" disabled={pending} onClick={onUseAnotherAccount}>
					Use another account
				</LiveButton>
				{flow && host && known && (
					<LiveButton variant="outline" className="w-full" disabled={pending} onClick={onGoBack}>
						Back to {host}
					</LiveButton>
				)}
			</div>
			<p className="text-center text-sm text-muted-foreground">
				<Link to="/account" className="underline-offset-4 hover:text-foreground hover:underline">
					Go to your account
				</Link>
			</p>
		</AuthPage>
	);
}
