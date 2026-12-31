import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import * as v from "valibot";
import { AuthPage } from "#/components/auth-page";
import { LiveButton } from "#/components/live-button";
import { Translated } from "#/components/translated";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { carriesASignature } from "#/lib/oauth-flow";
import { sayText, sayWith, useSay } from "#/lib/say";
import { optionalOrDropped, searchObject } from "#/lib/schema";
import { getAuthOptions } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";
import { turnstileError, useTurnstile } from "#/lib/turnstile";

export const Route = createFileRoute("/forgot-password")({
	validateSearch: searchObject({ email: optionalOrDropped(v.string()) }),
	beforeLoad: ({ search }) => {
		if (carriesASignature(search)) {
			throw redirect({ to: "/forgot-password", search: { email: search.email } });
		}
	},
	loader: async () => {
		const [options, copy] = await Promise.all([getAuthOptions(), getLoginCopy()]);
		return { ...options, copy };
	},
	component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<ForgotPassword />
		</Translated>
	);
}

function ForgotPassword() {
	const options = Route.useLoaderData();
	const say = useSay();
	const search = Route.useSearch();
	const [sentTo, setSentTo] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const turnstile = useTurnstile(options.turnstileSiteKey);
	useDocumentTitle(sayText(say, "Reset your password"));

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const email = String(new FormData(event.currentTarget).get("email")).trim();
		setPending(true);
		setError(null);
		try {
			const result = await authClient.requestPasswordReset({
				email,
				redirectTo: "/reset-password",
				fetchOptions: { headers: await turnstile.check() },
			});
			if (result.error) {
				setError(turnstileError(result.error.message) ?? "Something went wrong");
				return;
			}
			setSentTo(email);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Something went wrong");
		} finally {
			setPending(false);
		}
	}

	if (!options.email) {
		return (
			<AuthPage
				title="Reset your password"
				description="This server does not send email, so it cannot send you a reset link. Ask whoever runs it to help."
			>
				<BackToSignIn />
			</AuthPage>
		);
	}

	if (sentTo) {
		return (
			<AuthPage
				title="Check your email"
				description={sayWith(
					say,
					"If {email} has an account and a link can be sent to it, it is on its way. The link works for one hour. If none comes, use the last one or wait an hour.",
					{ email: <span className="text-foreground">{sentTo}</span> },
				)}
			>
				<BackToSignIn />
			</AuthPage>
		);
	}

	return (
		<AuthPage
			title="Reset your password"
			description="Enter the email address you sign in with. We will send it a link to choose a new password."
		>
			<form onSubmit={onSubmit} className="space-y-4">
				<div className="space-y-2">
					<Label htmlFor="email">{say("Email")}</Label>
					<Input
						id="email"
						name="email"
						type="email"
						autoComplete="email"
						defaultValue={search.email}
						autoFocus
						required
					/>
				</div>
				{turnstile.element}
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{say(error)}
					</p>
				)}
				<LiveButton type="submit" className="w-full" disabled={pending}>
					{say("Send reset link")}
				</LiveButton>
			</form>
			<BackToSignIn />
		</AuthPage>
	);
}

function BackToSignIn() {
	const say = useSay();
	return (
		<p className="text-center text-sm text-muted-foreground">
			<Link to="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
				{say("Back to sign in")}
			</Link>
		</p>
	);
}
