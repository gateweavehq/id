import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import * as v from "valibot";
import { AuthPage } from "#/components/auth-page";
import { failureMessage } from "#/components/expired-link";
import { LiveButton } from "#/components/live-button";
import { Translated } from "#/components/translated";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import {
	asksForNewAccount,
	flowSearch,
	inFlow,
	onItsWay,
	type Search,
	welcomeIsDone,
} from "#/lib/oauth-flow";
import { safeRedirect } from "#/lib/redirect";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { sayText, sayWith, useSay } from "#/lib/say";
import { looseSearchObject, optionalOrDropped } from "#/lib/schema";
import { getSession, signInMethods } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";

// Loose, because on the way to an app the query is the app's signed request. See `lib/oauth-flow`.
const welcomeSearch = looseSearchObject({
	/** Where to go once there is a password. */
	redirect: optionalOrDropped(v.string()),
});

/**
 * The last step of signing up: the address is proven, so now a password can belong to the person
 * who proved it. The provider sends people here on the way to an app too: those who have only proved
 * an address, and everyone an app asked to see this for, with `prompt=create`, until told they are
 * done.
 */
export const Route = createFileRoute("/welcome")({
	validateSearch: welcomeSearch,
	beforeLoad: async ({ search }) => {
		const next = safeRedirect(search.redirect) ?? "/account";
		const flow = inFlow(search);
		const session = await getSession();
		if (!session) {
			if (flow && asksForNewAccount(search)) {
				throw redirect({ to: "/signup", search: flowSearch(search) });
			}
			throw redirect({ to: "/login", search: flow ? flowSearch(search) : { redirect: next } });
		}
		const settled = welcomeIsDone(search, await signInMethods());
		if (settled && !flow) throw redirect({ href: next });
		return { session, next, settled };
	},
	loader: () => getLoginCopy(),
	component: WelcomePage,
});

/**
 * Tells the provider this person is done here, and it takes them on to the app. Returns what to say
 * if it did not.
 */
async function carryOn(search: Search): Promise<ReactNode> {
	const result = await requestOrNull(
		authClient.$fetch("/oauth2/continue", { method: "POST", body: { created: true } }),
	);
	if (!result) return REQUEST_NOT_SENT;
	return onItsWay(result.data) ? null : failureMessage(result.error ?? {}, search);
}

/** Someone with nothing left to do here, whom the provider sent on the way to an app. */
function CarryingOn() {
	const search = Route.useSearch();
	const [error, setError] = useState<ReactNode>(null);
	const say = useSay();
	useDocumentTitle(sayText(say, "Signing you in"));

	useEffect(() => {
		void carryOn(search).then(setError);
	}, [search]);

	return (
		<AuthPage title="Signing you in">
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{say(error)}
				</p>
			)}
		</AuthPage>
	);
}

function WelcomePage() {
	const { settled } = Route.useRouteContext();
	return (
		<Translated copy={Route.useLoaderData()}>
			{settled ? <CarryingOn /> : <PasswordForm />}
		</Translated>
	);
}

function PasswordForm() {
	const { session, next } = Route.useRouteContext();
	const search = Route.useSearch();
	const router = useRouter();
	const [error, setError] = useState<ReactNode>(null);
	const [pending, setPending] = useState(false);
	/** The password is chosen, and only going on to the app is left: it cannot be chosen twice. */
	const chosen = useRef(false);
	const say = useSay();
	useDocumentTitle(sayText(say, "Choose a password"));

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const newPassword = String(form.get("password"));
		if (newPassword !== String(form.get("confirm"))) {
			setError("The passwords do not match");
			return;
		}
		setPending(true);
		setError(null);
		if (!chosen.current) {
			const result = await requestOrNull(
				authClient.$fetch("/account/first-password", { method: "POST", body: { newPassword } }),
			);
			if (!result) {
				setPending(false);
				setError(REQUEST_NOT_SENT);
				return;
			}
			if (result.error) {
				setPending(false);
				setError(failureMessage(result.error, search));
				return;
			}
			chosen.current = true;
		}
		if (inFlow(search)) {
			const failure = await carryOn(search);
			if (failure) {
				setPending(false);
				setError(failure);
			}
			return;
		}
		await router.navigate({ href: next });
	}

	return (
		<AuthPage
			title="Choose a password"
			description={sayWith(say, "You will use it to sign in as {email}.", {
				email: <span className="text-foreground">{session.user.email}</span>,
			})}
		>
			<form onSubmit={onSubmit} className="space-y-4">
				{/* Tells a password manager which account this password belongs to. */}
				<input
					type="email"
					name="email"
					autoComplete="username"
					value={session.user.email}
					readOnly
					hidden
				/>
				<div className="space-y-2">
					<Label htmlFor="password">{say("Password")}</Label>
					<Input
						id="password"
						name="password"
						type="password"
						minLength={8}
						autoComplete="new-password"
						aria-describedby="password-hint"
						autoFocus
						required
					/>
					<p id="password-hint" className="text-xs text-muted-foreground">
						{say("At least 8 characters.")}
					</p>
				</div>
				<div className="space-y-2">
					<Label htmlFor="confirm">{say("Repeat it")}</Label>
					<Input
						id="confirm"
						name="confirm"
						type="password"
						minLength={8}
						autoComplete="new-password"
						required
					/>
				</div>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{say(error)}
					</p>
				)}
				<LiveButton type="submit" className="w-full" disabled={pending}>
					{say("Continue")}
				</LiveButton>
			</form>
		</AuthPage>
	);
}
