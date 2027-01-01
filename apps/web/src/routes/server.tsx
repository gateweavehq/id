import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { useFocusBack } from "#/components/account-section";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { LiveButton } from "#/components/live-button";
import { SignUpList } from "#/components/sign-up-list";
import { Translated, useLocale } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { useCopy } from "#/components/use-copy";
import { authClient } from "#/lib/auth-client";
import { formatMoment } from "#/lib/dates";
import { getLoginCopy } from "#/lib/login-copy";
import { carriesASignature } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { sayText, sayWith, usePhrase, useSay } from "#/lib/say";
import { getAuthOptions, getSession, hasPassword, ownsThisServer } from "#/lib/session";
import { signUpWords } from "#/lib/sign-up-words";
import { useDocumentTitle } from "#/lib/title";
import { sayFailure, workspaceFailure } from "#/lib/workspace";

/** Who can make an account on this server. To anyone but its owner, this page does not exist. */
export const Route = createFileRoute("/server")({
	beforeLoad: async ({ search }) => {
		if (carriesASignature(search)) throw redirect({ to: "/server" });
		if (!(await getSession())) throw redirect({ to: "/login", search: { redirect: "/server" } });
		if (!(await ownsThisServer())) throw notFound();
	},
	loader: async () => {
		const [options, password, copy] = await Promise.all([
			getAuthOptions(),
			hasPassword(),
			getLoginCopy(),
		]);
		return { ...options, hasPassword: password, copy };
	},
	component: ServerPage,
});

interface Invitation {
	id: string;
	email: string;
	expiresAt: string | Date;
}

interface Settings {
	signUp: "open" | "closed";
	invitations: Invitation[];
	sendsEmail: boolean;
}

/** The connection broke: the server may have made the invitation all the same. */
const INVITATION_UNCERTAIN =
	"No answer came back, so the invitation may exist already. Check the list before you try again.";

async function send(path: string, body: object) {
	const result = await requestOrNull(
		authClient.$fetch<Record<string, unknown>>(path, { method: "POST", body }),
	);
	if (!result) return { failure: REQUEST_NOT_SENT, data: null };
	return result.error
		? { failure: workspaceFailure(result.error), data: null }
		: { failure: null, data: result.data };
}

function ServerPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<ServerSettings />
		</Translated>
	);
}

function ServerSettings() {
	const say = useSay();
	const t = usePhrase();
	const locale = useLocale();
	const options = Route.useLoaderData();
	const [settings, setSettings] = useState<Settings | null>(null);
	const [error, setError] = useState<string | null>(null);
	const legal = useLegalLinks();
	useDocumentTitle(sayText(say, "This server"));

	const load = useCallback(async () => {
		const result = await requestOrNull(authClient.$fetch<Settings>("/deployment/get"));
		if (!result) setError(REQUEST_NOT_SENT);
		else if (result.error)
			setError(result.error.message ?? "This server's settings could not be loaded");
		else {
			setError(null);
			setSettings(result.data);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	return (
		<main lang={locale} className="mx-auto max-w-lg space-y-10 p-6 pt-24">
			<header className="flex items-center justify-between gap-4">
				<h1 className="text-xl font-semibold tracking-tight">{say("This server")}</h1>
				<Link to="/account" className="text-sm text-muted-foreground hover:text-foreground">
					{say("Your account")}
				</Link>
			</header>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{sayFailure(error, t)}
				</p>
			)}
			{settings === null ? (
				!error && <p className="text-sm text-muted-foreground">{say("Loading…")}</p>
			) : (
				<>
					<SignUp
						signUp={settings.signUp}
						email={options.email}
						github={options.github}
						reload={load}
					/>
					<SignUpList signUp={settings.signUp} />
					<Invite settings={settings} reload={load} />
					{!settings.sendsEmail && <HelpBackIn hasPassword={options.hasPassword} />}
				</>
			)}
			<LegalLinks links={legal} />
		</main>
	);
}

function SignUp({
	signUp,
	email,
	github,
	reload,
}: {
	signUp: Settings["signUp"];
	email: boolean;
	github: boolean;
	reload: () => Promise<void>;
}) {
	const say = useSay();
	const t = usePhrase();
	const [asked, setAsked] = useState(false);
	const opener = useFocusBack<HTMLButtonElement>(asked);
	const [error, setError] = useState<string | null>(null);
	const words = signUpWords({ signUp, email, github });

	async function change(to: Settings["signUp"]) {
		setError(null);
		setAsked(false);
		const { failure } = await send("/deployment/sign-up", { signUp: to });
		if (failure) setError(failure);
		await reload();
	}

	return (
		<section aria-labelledby="sign-up-heading" className="space-y-4">
			<h2 id="sign-up-heading" className="text-sm font-semibold">
				{say("Who can make an account")}
			</h2>
			<div className="space-y-3 rounded-lg border p-4">
				<p className="text-sm">{say(words.now)}</p>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				{signUp === "open" ? (
					<Button variant="outline" size="sm" onClick={() => change("closed")}>
						{say("Close sign-up")}
					</Button>
				) : words.opening === null ? null : asked ? (
					<div className="space-y-3">
						<p className="text-sm text-muted-foreground">{say(words.opening)}</p>
						<div className="flex flex-wrap gap-2">
							<Button variant="destructive" size="sm" onClick={() => change("open")}>
								{say("Yes, open it")}
							</Button>
							<Button variant="ghost" size="sm" autoFocus onClick={() => setAsked(false)}>
								{say("Keep it closed")}
							</Button>
						</div>
					</div>
				) : (
					<Button ref={opener} variant="outline" size="sm" onClick={() => setAsked(true)}>
						{say("Open sign-up")}
					</Button>
				)}
			</div>
		</section>
	);
}

function Invite({ settings, reload }: { settings: Settings; reload: () => Promise<void> }) {
	const say = useSay();
	const t = usePhrase();
	const locale = useLocale();
	const [error, setError] = useState<string | null>(null);
	const [sent, setSent] = useState<string | null>(null);
	const [link, setLink] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const formElement = event.currentTarget;
		const email = String(new FormData(formElement).get("email")).trim();
		setPending(true);
		setError(null);
		setSent(null);
		setLink(null);
		const { failure, data } = await send("/deployment/invitations/create", { email });
		setPending(false);
		if (failure) {
			const lost = failure === REQUEST_NOT_SENT;
			setError(lost ? INVITATION_UNCERTAIN : failure);
			if (lost) await reload();
			return;
		}
		if (typeof data?.link === "string") setLink(data.link);
		else if (data?.sent === false) setError("Invited, but the email could not be sent.");
		else setSent(email);
		formElement.reset();
		await reload();
	}

	async function withdraw(id: string) {
		setError(null);
		setSent(null);
		setLink(null);
		const { failure } = await send("/deployment/invitations/cancel", { id });
		if (failure) setError(failure);
		await reload();
	}

	return (
		<section aria-labelledby="invite-heading" className="space-y-4">
			<h2 id="invite-heading" className="text-sm font-semibold">
				{say("Invite someone to this server")}
			</h2>
			<form onSubmit={onSubmit} className="space-y-4 rounded-lg border p-4">
				<div className="space-y-2">
					<Label htmlFor="invite-email">{say("Their email")}</Label>
					<Input id="invite-email" name="email" type="email" autoComplete="off" required />
				</div>
				{!settings.sendsEmail && (
					<p className="text-sm text-muted-foreground">
						{say(
							"This server does not send email, so you get a link to pass on yourself. Nothing checks the address, so whoever opens the link gets an account with it.",
						)}
					</p>
				)}
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				{sent && (
					<p role="status" className="text-sm break-words text-muted-foreground">
						{t("An invitation is on its way to {email}.", { email: sent })}
					</p>
				)}
				<LiveButton type="submit" variant="outline" size="sm" pending={pending}>
					{say("Invite")}
				</LiveButton>
				{link && (
					<LinkToPassOn key={link} id="invite-link" link={link}>
						{say(
							"It works once, for 7 days. You will not see it again, though you can invite them again for a new one.",
						)}
					</LinkToPassOn>
				)}
			</form>

			{settings.invitations.length > 0 && (
				<ul aria-label={t("Open invitations")} className="divide-y rounded-lg border text-sm">
					{settings.invitations.map((invitation) => (
						<li
							key={invitation.id}
							className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
						>
							<div className="min-w-0">
								<p className="font-medium break-all">{invitation.email}</p>
								<p className="text-xs text-muted-foreground">
									{t("Until {date}", { date: formatMoment(invitation.expiresAt, locale) })}
								</p>
							</div>
							<Button
								variant="ghost"
								size="sm"
								className="shrink-0"
								aria-label={t("Withdraw the invitation to {email}", { email: invitation.email })}
								onClick={() => withdraw(invitation.id)}
							>
								{say("Withdraw")}
							</Button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

/** A server that sends email lets people do this for themselves, and has no such thing. */
function HelpBackIn({ hasPassword }: { hasPassword: boolean }) {
	const say = useSay();
	const t = usePhrase();
	const [error, setError] = useState<string | null>(null);
	const [link, setLink] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const formElement = event.currentTarget;
		const form = new FormData(formElement);
		setPending(true);
		setError(null);
		setLink(null);
		const { failure, data } = await send("/deployment/password-link", {
			email: String(form.get("email")).trim(),
			...(hasPassword && { password: String(form.get("password")) }),
		});
		setPending(false);
		if (failure) {
			setError(failure);
			return;
		}
		if (typeof data?.link === "string") setLink(data.link);
		formElement.reset();
	}

	return (
		<section aria-labelledby="help-heading" className="space-y-4">
			<h2 id="help-heading" className="text-sm font-semibold">
				{say("Help someone back in")}
			</h2>
			<form onSubmit={onSubmit} className="space-y-4 rounded-lg border p-4">
				<p className="text-sm text-muted-foreground">
					{say(
						"This server does not send email, so nobody can reset a password for themselves. This makes a link for choosing a new password for their account. Using it signs them out everywhere and leaves two-factor sign-in on. Their activity shows that you made it.",
					)}
				</p>
				<div className="space-y-2">
					<Label htmlFor="help-email">{say("The email they sign in with")}</Label>
					<Input id="help-email" name="email" type="email" autoComplete="off" required />
				</div>
				{hasPassword && (
					<div className="space-y-2">
						<Label htmlFor="help-password">{say("Your password")}</Label>
						<Input
							id="help-password"
							name="password"
							type="password"
							autoComplete="current-password"
							required
						/>
					</div>
				)}
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				<LiveButton type="submit" variant="outline" size="sm" pending={pending}>
					{say("Make a link")}
				</LiveButton>
				{link && (
					<LinkToPassOn key={link} id="help-link" link={link}>
						{say(
							"Whoever opens it can choose the password, so send it only to them. It works once, for 24 hours. You will not see it again, though you can make another, which replaces it.",
						)}
					</LinkToPassOn>
				)}
			</form>
		</section>
	);
}

function LinkToPassOn({ id, link, children }: { id: string; link: string; children: ReactNode }) {
	const say = useSay();
	const { state: copied, copy } = useCopy(link);
	return (
		<div className="space-y-2 border-t pt-4">
			<Label htmlFor={id}>{say("Send them this link")}</Label>
			<Input
				id={id}
				readOnly
				value={link}
				className="font-mono text-xs"
				onFocus={(event) => event.currentTarget.select()}
			/>
			<p className="text-sm text-muted-foreground">{children}</p>
			{copied === "failed" && (
				<p role="alert" className="text-sm text-destructive">
					{say("Your browser did not let this page copy it. Select the link and copy it yourself.")}
				</p>
			)}
			<Button type="button" variant="outline" size="sm" onClick={copy}>
				{say(copied === "yes" ? "Copied" : "Copy")}
			</Button>
		</div>
	);
}
