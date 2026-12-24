import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { Translated, useLocale } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { getLoginCopy } from "#/lib/login-copy";
import { useSay } from "#/lib/say";
import { getAccessRequestUrl, getSession, getSignUpState } from "#/lib/session";

export const Route = createFileRoute("/")({
	beforeLoad: async () => {
		if (await getSession()) throw redirect({ to: "/account" });
	},
	loader: async () => {
		const [signUp, accessUrl, copy] = await Promise.all([
			getSignUpState(),
			getAccessRequestUrl(),
			getLoginCopy(),
		]);
		return { byInvitation: signUp === "by-invitation", accessUrl, copy };
	},
	component: HomePage,
});

function HomePage() {
	return (
		<Translated copy={Route.useLoaderData().copy}>
			<Home />
		</Translated>
	);
}

function Home() {
	const legal = useLegalLinks();
	const say = useSay();
	// A server that takes accounts by invitation sends nobody to a sign-up page that would turn them away.
	const { byInvitation, accessUrl } = Route.useLoaderData();
	return (
		<main lang={useLocale()} className="flex min-h-svh items-center justify-center p-6">
			<div className="w-full max-w-sm space-y-6">
				<img src="/favicon.svg" alt="" width={40} height={40} />
				<div className="space-y-1.5">
					<h1 className="text-xl font-semibold tracking-tight">Gateweave ID</h1>
					<p className="text-sm text-muted-foreground">
						{say(
							"One account that signs you in to the apps connected to it. It is an open-source identity provider that runs on Cloudflare, in early development.",
						)}
					</p>
					{byInvitation && (
						<p className="text-sm text-muted-foreground">
							{say("This server takes new accounts by invitation.")}
							{!accessUrl && <> {say("Ask whoever runs it for one.")}</>}
						</p>
					)}
				</div>
				<div className="flex gap-3">
					<Button asChild className="flex-1">
						<Link to="/login">{say("Sign in")}</Link>
					</Button>
					{!byInvitation && (
						<Button asChild variant="outline" className="flex-1">
							<Link to="/signup">{say("Create an account")}</Link>
						</Button>
					)}
					{byInvitation && accessUrl && (
						<Button asChild variant="outline" className="flex-1">
							<a href={accessUrl} rel="noopener noreferrer">
								{say("Ask for access")}
							</a>
						</Button>
					)}
				</div>
				<LegalLinks links={legal} />
			</div>
		</main>
	);
}
