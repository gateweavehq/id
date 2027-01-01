import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import * as v from "valibot";
import { AskForAccess } from "#/components/ask-for-access";
import { AuthPage } from "#/components/auth-page";
import { failureMessage } from "#/components/expired-link";
import { GitHubSignIn } from "#/components/github-sign-in";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { LiveButton } from "#/components/live-button";
import { NewAccountForm } from "#/components/new-account-form";
import { SignInDivider } from "#/components/sign-in-divider";
import { Status } from "#/components/status";
import { Translated, useLocale } from "#/components/translated";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { flowSearch, inFlow, onItsWay, type Search } from "#/lib/oauth-flow";
import { safeRedirect } from "#/lib/redirect";
import { REQUEST_NOT_SENT, requestAfterCheck, requestOrNull } from "#/lib/request-failure";
import { sayText, sayWith, useSay } from "#/lib/say";
import { looseSearchObject, optionalOrDropped } from "#/lib/schema";
import { getAccessRequestUrl, getAuthOptions, getSession, getSignUpState } from "#/lib/session";
import { useDocumentTitle } from "#/lib/title";
import { TURNSTILE_FAILED, turnstileError, useTurnstile } from "#/lib/turnstile";

// Loose, because on the way to an app the query is the app's signed request. See `lib/oauth-flow`.
const signUpSearch = looseSearchObject({
	/** Where to go once the account is set up. */
	redirect: optionalOrDropped(v.string()),
	/** Prefills the email field. */
	email: optionalOrDropped(v.string()),
});

export const Route = createFileRoute("/signup")({
	validateSearch: signUpSearch,
	beforeLoad: async ({ search }) => {
		// On the way to an app, someone signed in only comes here when the app wants them to sign in again.
		if (inFlow(search)) return;
		if (await getSession()) throw redirect({ href: safeRedirect(search.redirect) ?? "/account" });
	},
	loader: async () => {
		const [options, signUp, accessUrl, copy] = await Promise.all([
			getAuthOptions(),
			getSignUpState(),
			getAccessRequestUrl(),
			getLoginCopy(),
		]);
		return { ...options, signUp, accessUrl, copy };
	},
	component: SignUpPage,
});

function SignUpPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<SignUp />
		</Translated>
	);
}

function SignUp() {
	const options = Route.useLoaderData();
	const say = useSay();
	const locale = useLocale();
	const search = Route.useSearch();
	const next = safeRedirect(search.redirect) ?? "/account";
	const router = useRouter();
	/** Who asked for a code, once one is on its way. */
	const [person, setPerson] = useState<{ name: string; email: string } | null>(null);
	/** Kept for whoever goes back to give another address. */
	const [typedName, setTypedName] = useState("");
	const [error, setError] = useState<ReactNode>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const turnstile = useTurnstile(options.turnstileSiteKey);
	const legal = useLegalLinks();
	useDocumentTitle(sayText(say, "Create your account"));

	/** Sends a code, and returns what went wrong if it did. */
	async function sendCode(email: string): Promise<ReactNode> {
		const outcome = await requestAfterCheck(turnstile.check, (headers) =>
			authClient.emailOtp.sendVerificationOtp({
				email,
				type: "sign-in",
				fetchOptions: { headers: { ...headers, "x-id-return": next } },
			}),
		);
		if (!outcome.ok) return outcome.failure === "check" ? TURNSTILE_FAILED : REQUEST_NOT_SENT;
		return outcome.result.error ? failureMessage(outcome.result.error, search) : null;
	}

	async function onAskForCode(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const email = String(form.get("email")).trim();
		const name = String(form.get("name")).trim();
		setPending(true);
		setError(null);
		const failure = await sendCode(email);
		setPending(false);
		if (failure) {
			setError(failure);
			return;
		}
		setTypedName(name);
		setPerson({ name, email });
	}

	async function onEnterCode(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!person) return;
		const otp = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
		setPending(true);
		setError(null);
		setNotice(null);
		const result = await requestOrNull(authClient.signIn.emailOtp({ ...person, otp }));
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
		if (onItsWay(result.data)) return;
		// Not `router.invalidate()` first: this page sends people with a session straight to `next`,
		// which would flash past before the welcome page.
		await router.navigate({ to: "/welcome", search: { redirect: next } });
	}

	async function onSendAnother() {
		if (!person) return;
		setError(null);
		setNotice(null);
		const failure = await sendCode(person.email);
		if (failure) setError(failure);
		else
			setNotice(
				"If another code can be sent, it is on its way. If none comes, use the last one or wait an hour.",
			);
	}

	if (!options.email && options.signUp === "unclaimed") {
		return (
			<AuthPage
				agreeing
				title="Claim this server"
				description={
					options.github
						? "It has no accounts yet. The first one owns it, and decides who else can join."
						: "It has no accounts yet. The first one owns it, and decides who else can join. This server does not send email, so nothing checks the address: use your real one."
				}
			>
				{options.github ? (
					<GitHubSignIn next={next} search={search} />
				) : (
					<>
						<NewAccountForm
							askAddress
							action="Claim this server"
							submit={async (person) => {
								try {
									const result = await authClient.$fetch("/deployment/claim", {
										method: "POST",
										body: person,
										headers: await turnstile.check(),
									});
									if (result.error)
										return turnstileError(result.error.message) ?? "Something went wrong";
								} catch (caught) {
									return caught instanceof Error ? caught.message : "Something went wrong";
								}
								await router.navigate({ to: "/server" });
								return null;
							}}
						/>
						{turnstile.element}
					</>
				)}
			</AuthPage>
		);
	}

	if (!options.email) {
		return (
			<AuthPage
				agreeing
				title="Create your account"
				description="This server does not send email, so it cannot check an address. Ask whoever runs it for an invitation."
			>
				{options.github && (
					<>
						<GitHubSignIn next={next} search={search} />
						<SignInDivider />
					</>
				)}
				<AskForAccess url={options.accessUrl} />
				<BackToSignIn search={search} />
			</AuthPage>
		);
	}

	if (person) {
		return (
			<AuthPage
				agreeing
				title="Enter the code"
				description={sayWith(
					say,
					options.signUp === "by-invitation"
						? "If {email} has an invitation and a code can be sent to it, it is on its way. The code works for 10 minutes. If the address already has an account, the email says so instead, and you can sign in. If none comes, use the last one or wait an hour, or ask whoever runs this server to invite you."
						: "If a code can be sent to {email}, it is on its way. It works for 10 minutes. If that address already has an account, the email says so instead, and you can sign in. If none comes, use the last one or wait an hour.",
					{ email: <span className="text-foreground">{person.email}</span> },
				)}
			>
				<form onSubmit={onEnterCode} className="space-y-4">
					<div className="space-y-2">
						<Label htmlFor="code">{say("Code")}</Label>
						<Input
							id="code"
							name="code"
							inputMode="numeric"
							autoComplete="one-time-code"
							pattern="[0-9 ]*"
							maxLength={7}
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
					<Status shown={Boolean(notice)} className="text-sm text-muted-foreground">
						{notice && say(notice)}
					</Status>
					<LiveButton type="submit" className="w-full" pending={pending}>
						{say("Create account")}
					</LiveButton>
				</form>
				<div className="flex justify-between text-sm text-muted-foreground">
					<button
						type="button"
						className="underline-offset-4 hover:text-foreground hover:underline"
						onClick={onSendAnother}
					>
						{say("Send another code")}
					</button>
					<button
						type="button"
						className="underline-offset-4 hover:text-foreground hover:underline"
						onClick={() => {
							setPerson(null);
							setError(null);
							setNotice(null);
						}}
					>
						{say("Use another address")}
					</button>
				</div>
			</AuthPage>
		);
	}

	return (
		<main lang={locale} className="flex min-h-svh items-center justify-center p-6">
			<div className="w-full max-w-sm space-y-6">
				<div className="space-y-1.5 text-center">
					<h1 className="text-xl font-semibold tracking-tight">{say("Create your account")}</h1>
					{options.signUp === "by-invitation" && (
						<p className="text-sm text-muted-foreground">
							{say(
								"This server takes new accounts by invitation. Use the address your invitation went to.",
							)}
						</p>
					)}
					{options.signUp === "unclaimed" && (
						<p className="text-sm text-muted-foreground">
							{say(
								"This server has no accounts yet. The first one owns it, and decides who else can join.",
							)}
						</p>
					)}
				</div>

				{options.github && (
					<>
						<GitHubSignIn next={next} search={search} />
						<SignInDivider />
					</>
				)}

				<form onSubmit={onAskForCode} className="space-y-4">
					<div className="space-y-2">
						<Label htmlFor="name">{say("Name")}</Label>
						<Input
							id="name"
							name="name"
							autoComplete="name"
							maxLength={100}
							defaultValue={typedName}
							required
						/>
					</div>
					<div className="space-y-2">
						<Label htmlFor="email">{say("Email")}</Label>
						<Input
							id="email"
							name="email"
							type="email"
							autoComplete="email"
							defaultValue={search.email}
							required
						/>
					</div>
					{turnstile.element}
					{error && (
						<p role="alert" className="text-sm text-destructive">
							{say(error)}
						</p>
					)}
					<LiveButton type="submit" className="w-full" pending={pending}>
						{say("Send me a code")}
					</LiveButton>
				</form>

				<AskForAccess url={options.accessUrl} />

				<BackToSignIn search={search} />

				<LegalLinks links={legal} agreeing />
			</div>
		</main>
	);
}

function BackToSignIn({ search }: { search: Search & { redirect?: string | undefined } }) {
	const say = useSay();
	return (
		<p className="text-center text-sm text-muted-foreground">
			{say("Already have an account?")}{" "}
			<Link
				to="/login"
				search={{ redirect: search.redirect, ...flowSearch(search) }}
				className="font-medium text-foreground underline-offset-4 hover:underline"
			>
				{say("Sign in")}
			</Link>
		</p>
	);
}
