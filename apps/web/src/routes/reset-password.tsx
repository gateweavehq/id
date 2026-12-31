import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import * as v from "valibot";
import { AuthPage } from "#/components/auth-page";
import { LiveButton } from "#/components/live-button";
import { Translated } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { carriesASignature } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { sayText, useSay } from "#/lib/say";
import { optionalOrDropped, searchObject } from "#/lib/schema";
import { getAuthOptions } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";

// Better Auth checks the emailed link and sends the browser here with the token, or with an
// error when the link is used up or expired. A link from the owner of a server that sends no email
// comes straight here with the token after the #, which a browser sends to nobody.
const resetSearch = searchObject({
	token: optionalOrDropped(v.string()),
	error: optionalOrDropped(v.string()),
});

export const Route = createFileRoute("/reset-password")({
	validateSearch: resetSearch,
	beforeLoad: ({ search }) => {
		if (carriesASignature(search)) {
			throw redirect({
				to: "/reset-password",
				search: { token: search.token, error: search.error },
			});
		}
	},
	// The token is in this page's URL, so it must not travel on as a referrer.
	head: () => ({ meta: [{ name: "referrer", content: "no-referrer" }] }),
	loader: async () => {
		const [options, copy] = await Promise.all([getAuthOptions(), getLoginCopy()]);
		return { ...options, copy };
	},
	component: ResetPasswordPage,
});

function ResetPasswordPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<ResetPassword />
		</Translated>
	);
}

function ResetPassword() {
	const options = Route.useLoaderData();
	const say = useSay();
	const { token: emailed, error: linkError } = Route.useSearch();
	// Only the browser can read it, so until this has run there is nothing to say about the link.
	const [passedOn, setPassedOn] = useState<string | null | undefined>(undefined);
	// The query keeps legacy links visible before the browser reads the fragment. Once it has,
	// a nonempty fragment wins; an empty one leaves that query as the compatibility fallback.
	const token = passedOn === undefined ? emailed : passedOn || emailed || null;
	const [expired, setExpired] = useState(false);
	const [done, setDone] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	useDocumentTitle(sayText(say, "Choose a new password"));

	useEffect(() => {
		const readFragment = () => {
			setPassedOn(window.location.hash.slice(1) || null);
			// A replacement link in the same tab must not inherit the last link's outcome.
			setExpired(false);
			setError(null);
			setDone(false);
			setPending(false);
		};
		readFragment();
		window.addEventListener("hashchange", readFragment);
		return () => window.removeEventListener("hashchange", readFragment);
	}, []);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const password = String(form.get("password"));
		if (password !== String(form.get("confirm"))) {
			setError("The passwords do not match");
			return;
		}
		// The fragment can move on before React re-renders, and even before its listener has
		// run; what the browser shows now is the only token worth submitting. Read it before
		// anything that locks the form, so a missing one leaves the form usable.
		const submittedToken = window.location.hash.slice(1) || emailed;
		if (!submittedToken) return;
		setPending(true);
		setError(null);
		const result = await requestOrNull(
			authClient.resetPassword({ newPassword: password, token: submittedToken }),
		);
		if ((window.location.hash.slice(1) || emailed) !== submittedToken) return;
		setPending(false);
		if (!result) {
			setError(REQUEST_NOT_SENT);
			return;
		}
		if (result.error) {
			if (result.error.code === "INVALID_TOKEN") setExpired(true);
			else setError(result.error.message ?? "Something went wrong");
			return;
		}
		setDone(true);
	}

	if (done) {
		return (
			<AuthPage
				title="Password changed"
				description="You were signed out on every device. Sign in with your new password."
			>
				<Button asChild className="w-full">
					<Link to="/login">{say("Sign in")}</Link>
				</Button>
			</AuthPage>
		);
	}

	if (token === undefined && !linkError) {
		return (
			<AuthPage title="Choose a new password">
				<p className="text-sm text-muted-foreground">{say("Reading your link…")}</p>
			</AuthPage>
		);
	}

	if (!token || linkError || expired) {
		if (!options.email) {
			return (
				<AuthPage
					title="This link no longer works"
					description="It works once, for 24 hours. Ask whoever runs this server for another."
				>
					<Button asChild className="w-full">
						<Link to="/login">{say("Back to sign in")}</Link>
					</Button>
				</AuthPage>
			);
		}
		return (
			<AuthPage
				title="This link no longer works"
				description="A reset link works once, for one hour. Ask for a new one."
			>
				<Button asChild className="w-full">
					<Link to="/forgot-password">{say("Send a new link")}</Link>
				</Button>
			</AuthPage>
		);
	}

	return (
		<AuthPage title="Choose a new password">
			<form key={token} onSubmit={onSubmit} className="space-y-4">
				<div className="space-y-2">
					<Label htmlFor="password">{say("New password")}</Label>
					<Input
						id="password"
						name="password"
						type="password"
						minLength={8}
						autoComplete="new-password"
						autoFocus
						required
					/>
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
					{say("Change password")}
				</LiveButton>
			</form>
		</AuthPage>
	);
}
