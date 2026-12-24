import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { Button } from "#/components/ui/button";
import { getAccessRequestUrl, getSession, getSignUpState } from "#/lib/session";

export const Route = createFileRoute("/")({
	beforeLoad: async () => {
		if (await getSession()) throw redirect({ to: "/account" });
	},
	loader: async () => {
		const [signUp, accessUrl] = await Promise.all([getSignUpState(), getAccessRequestUrl()]);
		return { byInvitation: signUp === "by-invitation", accessUrl };
	},
	component: Home,
});

function Home() {
	const legal = useLegalLinks();
	// A server that takes accounts by invitation sends nobody to a sign-up page that would turn them away.
	const { byInvitation, accessUrl } = Route.useLoaderData();
	return (
		<main className="flex min-h-svh items-center justify-center p-6">
			<div className="w-full max-w-sm space-y-6">
				<img src="/favicon.svg" alt="" width={40} height={40} />
				<div className="space-y-1.5">
					<h1 className="text-xl font-semibold tracking-tight">Gateweave ID</h1>
					<p className="text-sm text-muted-foreground">
						One account that signs you in to the apps connected to it. It is an open-source identity
						provider that runs on Cloudflare, in early development.
					</p>
					{byInvitation && (
						<p className="text-sm text-muted-foreground">
							This server takes new accounts by invitation.
							{!accessUrl && " Ask whoever runs it for one."}
						</p>
					)}
				</div>
				<div className="flex gap-3">
					<Button asChild className="flex-1">
						<Link to="/login">Sign in</Link>
					</Button>
					{!byInvitation && (
						<Button asChild variant="outline" className="flex-1">
							<Link to="/signup">Create an account</Link>
						</Button>
					)}
					{byInvitation && accessUrl && (
						<Button asChild variant="outline" className="flex-1">
							<a href={accessUrl} rel="noopener noreferrer">
								Ask for access
							</a>
						</Button>
					)}
				</div>
				<LegalLinks links={legal} />
			</div>
		</main>
	);
}
