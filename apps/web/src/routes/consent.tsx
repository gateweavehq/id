import { createFileRoute, redirect } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import * as v from "valibot";
import { AuthPage } from "#/components/auth-page";
import { failureMessage } from "#/components/expired-link";
import { LiveButton } from "#/components/live-button";
import { Translated } from "#/components/translated";
import { scopeWords } from "#/lib/allowed-app";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { getAppToAllow } from "#/lib/oauth-app";
import { flowSearch, onItsWay } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { sayText, sayWith, useSay } from "#/lib/say";
import { looseSearchObject, optionalOrDropped } from "#/lib/schema";
import { getSession } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";

const consentSearch = looseSearchObject({
	client_id: optionalOrDropped(v.pipe(v.string(), v.maxCodePoints(200))),
	scope: optionalOrDropped(v.string()),
});

/**
 * Asks whether an app may have what it asked for. First-party apps only come here when they ask to,
 * with `prompt=consent`. Apps a workspace adds always do, the first time, and this says whose they are
 * and where they go, as their names are whatever an admin chose. What this page shows is not what is
 * decided: the answer goes back with the signed query, and the provider reads that alone.
 */
export const Route = createFileRoute("/consent")({
	validateSearch: consentSearch,
	beforeLoad: async ({ search }) => {
		const session = await getSession();
		if (!session) throw redirect({ to: "/login", search: flowSearch(search) });
		return { session };
	},
	loaderDeps: ({ search }) => ({ clientId: search.client_id }),
	loader: async ({ deps }) => {
		const [about, copy] = await Promise.all([
			deps.clientId ? getAppToAllow({ data: deps.clientId }) : null,
			getLoginCopy(),
		]);
		// Someone with another person's link has nothing to answer, as either answer would send them to it.
		if (!about) throw redirect({ to: "/no-access" });
		return { about, copy };
	},
	component: ConsentPage,
});

function ConsentPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<Consent />
		</Translated>
	);
}

function Consent() {
	const say = useSay();
	const { session } = Route.useRouteContext();
	const { about } = Route.useLoaderData();
	const search = Route.useSearch();
	const [error, setError] = useState<ReactNode>(null);
	const [pending, setPending] = useState(false);
	const app = about.name ?? sayText(say, "This app");
	const scopes = scopeWords((search.scope ?? "").split(" "));
	useDocumentTitle(sayText(say, "Allow access"));

	async function answer(accept: boolean) {
		setPending(true);
		setError(null);
		const result = await requestOrNull(
			authClient.$fetch("/oauth2/consent", {
				method: "POST",
				body: { accept },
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
			title={sayText(say, "Allow {app} to use your account?").replace("{app}", () => app)}
			description={
				<>
					{sayWith(say, "You are signed in as {email}.", {
						email: <span className="text-foreground">{session.user.email}</span>,
					})}
				</>
			}
		>
			{scopes.length > 0 && (
				<ul className="list-disc space-y-1 pl-5 text-sm">
					{scopes.map((words) => (
						<li key={words}>{say(words)}</li>
					))}
				</ul>
			)}
			{about.workspace && (
				<p className="text-sm text-muted-foreground">
					{sayWith(
						say,
						"An admin of {workspace} added this app. Nobody has checked who runs it, so allow it only if you know what it is.",
						{ workspace: <span className="text-foreground">{about.workspace}</span> },
					)}
				</p>
			)}
			{about.host && (
				<p className="text-sm text-muted-foreground">
					{sayWith(say, "Your answer takes you to {host}.", {
						host: <span className="text-foreground">{about.host}</span>,
					})}
				</p>
			)}
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{say(error)}
				</p>
			)}
			<div className="flex gap-3">
				<LiveButton className="flex-1" pending={pending} onClick={() => answer(true)}>
					{say("Allow")}
				</LiveButton>
				<LiveButton
					variant="outline"
					className="flex-1"
					pending={pending}
					onClick={() => answer(false)}
				>
					{say("Deny")}
				</LiveButton>
			</div>
		</AuthPage>
	);
}
