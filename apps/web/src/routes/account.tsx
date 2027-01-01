import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { AccountActivity } from "#/components/account-activity";
import { AccountApps, AccountProducts } from "#/components/account-apps";
import { AccountDelete } from "#/components/account-delete";
import { AccountPasskeys } from "#/components/account-passkeys";
import { AccountPassword } from "#/components/account-password";
import { AccountProfile } from "#/components/account-profile";
import { AccountCard, AccountGroup, CARD_ACTION_ROW } from "#/components/account-section";
import { AccountSessions } from "#/components/account-sessions";
import { AccountSignIn } from "#/components/account-sign-in";
import { AccountTwoFactor } from "#/components/account-two-factor";
import { AccountWorkspaces } from "#/components/account-workspaces";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { Translated, useLocale } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth-client";
import { getLoginCopy } from "#/lib/login-copy";
import { carriesASignature } from "#/lib/oauth-flow";
import { REQUEST_NOT_SENT, requestOrNull } from "#/lib/request-failure";
import { usePhrase } from "#/lib/say";
import { getAuthOptions, getSession, getWaysToSignIn, ownsThisServer } from "#/lib/session";
import { forgetLoadedPages, loadAfresh } from "#/lib/session-end";
import { isTwoFactor } from "#/lib/sign-in-method";
import { useDocumentTitle } from "#/lib/title";

export const Route = createFileRoute("/account")({
	beforeLoad: async ({ search }) => {
		if (carriesASignature(search)) throw redirect({ to: "/account" });
		const session = await getSession();
		if (!session) throw redirect({ to: "/login", search: { redirect: "/account" } });
		return { session };
	},
	loader: async () => {
		const [ways, options, owner, copy] = await Promise.all([
			getWaysToSignIn(),
			getAuthOptions(),
			ownsThisServer(),
			getLoginCopy(),
		]);
		return {
			ways,
			email: options.email,
			passkeys: options.passkeys,
			addPasskeys: options.addPasskeys,
			github: options.github,
			apps: options.apps,
			owner,
			copy,
		};
	},
	component: AccountPage,
});

/** The parts of the page, in the order they come, for the row of links at its top. */
const PARTS = [
	{ id: "profile", title: "Profile" },
	{ id: "sign-in", title: "Sign-in" },
	{ id: "devices", title: "Devices" },
	{ id: "apps", title: "Apps" },
	{ id: "activity", title: "Activity" },
] as const;

function AccountPage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<Account />
		</Translated>
	);
}

function Account() {
	const t = usePhrase();
	const locale = useLocale();
	// English is how the document is already marked.
	const lang = locale === "en" ? undefined : locale;
	const { session } = Route.useRouteContext();
	const data = Route.useLoaderData();
	const router = useRouter();
	const legal = useLegalLinks();
	// In place, because a word on the sign-in page would be something anyone could put in a link.
	const [deleted, setDeleted] = useState(false);
	const [signedOut, setSignedOut] = useState(false);
	const [signingOut, setSigningOut] = useState(false);
	const [signOutFailed, setSignOutFailed] = useState(false);
	useDocumentTitle(deleted ? t("Account deleted") : signedOut ? t("Signed out") : t("Account"));

	if (signedOut) {
		return (
			<main lang={lang} className="mx-auto max-w-lg space-y-4 p-6 pt-24">
				<h1 className="text-xl font-semibold tracking-tight">
					{t("You are signed out everywhere")}
				</h1>
				<p role="status" className="text-sm text-muted-foreground">
					{t(
						"Every session of this account has ended, here and anywhere else. Some apps you signed in to with it are told, and may still take a while to sign you out. Apps a workspace added are not told: sign out in each of them too.",
					)}
				</p>
				<Button asChild variant="outline" size="sm">
					<a href="/login">{t("Go to sign-in")}</a>
				</Button>
				<LegalLinks links={legal} />
			</main>
		);
	}

	if (deleted) {
		return (
			<main lang={lang} className="mx-auto max-w-lg space-y-4 p-6 pt-24">
				<h1 className="text-xl font-semibold tracking-tight">{t("Your account is deleted")}</h1>
				<p role="status" className="text-sm text-muted-foreground">
					{t(
						"Apps you signed in to keep what they already hold about you, and some may keep you signed in for a while, so delete your account in each of them too.",
					)}
				</p>
				<Button asChild variant="outline" size="sm">
					<a href="/login">{t("Go to sign-in")}</a>
				</Button>
				<LegalLinks links={legal} />
			</main>
		);
	}

	const twoFactorOn = session.user.twoFactorEnabled === true;
	const signedInWithTwoFactors = isTwoFactor(session.session.signInMethod);
	// Only what the gates open for, and only while its ten minutes run. The server checks its own
	// clock on every path; this is what the page shows in the meantime.
	const confirmedAt = (session.session as { factorConfirmedAt?: string | Date | null })
		.factorConfirmedAt;
	const factorConfirmed =
		confirmedAt != null && Date.now() - new Date(confirmedAt).getTime() < 10 * 60 * 1000;

	return (
		<main lang={lang} className="mx-auto max-w-2xl p-6 pt-16 sm:pt-24">
			<header className="flex items-start justify-between gap-4 pb-6">
				<div className="min-w-0">
					<h1 className="text-xl font-semibold tracking-tight">{t("Your account")}</h1>
					<p className="break-words text-sm text-muted-foreground">{session.user.name}</p>
					<p className="break-words text-sm text-muted-foreground">{session.user.email}</p>
				</div>
				<Button
					variant="ghost"
					size="sm"
					className="shrink-0"
					disabled={signingOut}
					onClick={async () => {
						setSigningOut(true);
						setSignOutFailed(false);
						try {
							const result = await requestOrNull(authClient.signOut());
							// Refused or not answered, the session is still open: say so and stay.
							if (!result || result.error) {
								setSignOutFailed(true);
								return;
							}
							loadAfresh("/login");
						} finally {
							setSigningOut(false);
						}
					}}
				>
					{t("Sign out")}
				</Button>
			</header>
			{signOutFailed && (
				<p role="alert" className="pb-4 text-sm text-destructive">
					{t(REQUEST_NOT_SENT)}
				</p>
			)}

			{/* It stays at the top of the window. A phone scrolls it sideways rather than the page. */}
			<nav
				aria-label={t("On this page")}
				className="sticky top-0 z-10 -mx-6 border-b bg-background px-6"
			>
				<ul className="flex gap-5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{PARTS.filter((part) => part.id !== "apps" || data.apps).map((part) => (
						<li key={part.id} className="shrink-0">
							<a
								href={`#${part.id}`}
								className="flex h-11 items-center text-sm text-muted-foreground hover:text-foreground"
							>
								{t(part.title)}
							</a>
						</li>
					))}
				</ul>
			</nav>

			<div className="space-y-12 pt-8">
				<AccountGroup id="profile" title={t("Profile")}>
					<AccountProfile
						name={session.user.name}
						email={session.user.email}
						change={
							data.email && data.passkeys
								? {
										hasPassword: data.ways.password,
										hasPasskey: (data.ways.passkeys ?? 0) > 0,
										hasAuthenticator: twoFactorOn,
										factorConfirmed,
									}
								: undefined
						}
					/>
					<AccountWorkspaces />
					{data.owner && (
						<AccountCard id="server-heading" title={t("This server")}>
							<div className={CARD_ACTION_ROW}>
								<p className="text-muted-foreground">
									{t("You run it. Who can make an account here.")}
								</p>
								<Button asChild variant="outline" size="sm">
									<Link to="/server">{t("Open settings")}</Link>
								</Button>
							</div>
						</AccountCard>
					)}
				</AccountGroup>

				<AccountGroup id="sign-in" title={t("Sign-in")}>
					<AccountSignIn
						has={{ ...data.ways, authenticator: twoFactorOn }}
						offered={{
							passkeys: data.passkeys,
							addPasskeys: data.addPasskeys,
							github: data.github,
						}}
					/>
					<AccountPassword email={session.user.email} hasPassword={data.ways.password} />
					{data.ways.password && (
						<AccountTwoFactor
							enabled={twoFactorOn}
							email={session.user.email}
							signedInWithTwoFactors={signedInWithTwoFactors}
							factorConfirmed={factorConfirmed}
							hasPasskey={(data.ways.passkeys ?? 0) > 0}
						/>
					)}
					{data.passkeys && (
						<AccountPasskeys
							canAdd={data.addPasskeys}
							twoFactorOn={twoFactorOn}
							signedInWithTwoFactors={signedInWithTwoFactors}
							factorConfirmed={factorConfirmed}
						/>
					)}
				</AccountGroup>

				<AccountGroup id="devices" title={t("Devices")}>
					{/* A changed password replaces this session, and with it what the list has to show. */}
					<AccountSessions
						key={session.session.id}
						currentId={session.session.id}
						onSignedOut={() => {
							forgetLoadedPages(router);
							setSignedOut(true);
						}}
					/>
				</AccountGroup>

				{data.apps && (
					<AccountGroup id="apps" title={t("Apps")}>
						<AccountProducts />
						<AccountApps />
					</AccountGroup>
				)}

				<AccountGroup id="activity" title={t("Activity")}>
					<AccountActivity hasPassword={data.ways.password} />
				</AccountGroup>

				<AccountDelete
					email={session.user.email}
					hasPassword={data.ways.password}
					onDeleted={() => {
						forgetLoadedPages(router);
						setDeleted(true);
					}}
				/>

				<LegalLinks links={legal} />
			</div>
		</main>
	);
}
