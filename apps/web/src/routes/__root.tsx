import { TanStackDevtools } from "@tanstack/react-devtools";
import { createRootRoute, HeadContent, Link, Scripts } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import type { ReactNode } from "react";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { Notice } from "#/components/notice";
import { InRootLanguage, useRootCopy } from "#/components/root-language";
import { Button } from "#/components/ui/button";
import { Toaster } from "#/components/ui/sonner";
import { getLoginCopy } from "#/lib/login-copy";
import { sayIn, sayText, useSay } from "#/lib/say";
import { getLegalLinks } from "#/lib/session";
import { PRODUCT_TITLE } from "#/lib/title";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
	head: ({ loaderData }) => {
		const description = sayText(
			sayIn(loaderData?.copy.words ?? {}),
			"Gateweave ID, an open-source identity provider for Cloudflare. Early development.",
		);
		return {
			meta: [
				{ charSet: "utf-8" },
				...(import.meta.env.VITE_ID_BUILD_ID
					? [{ name: "gateweave-build", content: import.meta.env.VITE_ID_BUILD_ID }]
					: []),
				{ name: "viewport", content: "width=device-width, initial-scale=1" },
				{ title: PRODUCT_TITLE },
				{ name: "description", content: description },
				// What a shared link shows. There is no picture made for it.
				{ property: "og:type", content: "website" },
				{ property: "og:title", content: PRODUCT_TITLE },
				{ property: "og:description", content: description },
			],
			links: [
				{ rel: "stylesheet", href: appCss },
				{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
				{ rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
			],
		};
	},
	// The same for every page: the links are set when the Worker is deployed, and the language is the
	// browser's. So fetched once per visit.
	loader: async () => {
		const [legal, copy] = await Promise.all([getLegalLinks(), getLoginCopy()]);
		return { legal, copy };
	},
	staleTime: Number.POSITIVE_INFINITY,
	shouldReload: false,
	shellComponent: RootDocument,
	notFoundComponent: NotFound,
});

function RootDocument({ children }: { children: ReactNode }) {
	const copy = useRootCopy();
	return (
		<html lang={copy?.locale ?? "en"}>
			<head>
				<HeadContent />
			</head>
			<body>
				{children}
				<Toaster />
				{import.meta.env.DEV && (
					<TanStackDevtools
						config={{ position: "bottom-right" }}
						plugins={[{ name: "TanStack Router", render: <TanStackRouterDevtoolsPanel /> }]}
					/>
				)}
				<Scripts />
			</body>
		</html>
	);
}

function NotFound() {
	return (
		<InRootLanguage>
			<NotFoundNotice />
		</InRootLanguage>
	);
}

function NotFoundNotice() {
	const say = useSay();
	return (
		<main className="grid min-h-svh place-items-center">
			<Notice
				heading="h1"
				title={sayText(say, "Page not found")}
				action={
					<Button asChild variant="outline">
						<Link to="/">{say("Go to Gateweave ID")}</Link>
					</Button>
				}
			>
				{say("Check the address, or start from the home page.")}
			</Notice>
			<LegalLinks links={useLegalLinks()} />
		</main>
	);
}
