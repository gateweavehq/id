import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { useLegalLinks } from "#/components/legal-links";
import { Notice } from "#/components/notice";
import { InRootLanguage } from "#/components/root-language";
import { Button } from "#/components/ui/button";
import { referenceIn } from "#/lib/error-reference";
import { isMissingCode, reloadOncePerBuild } from "#/lib/new-build";
import { sayText, sayWith, useSay } from "#/lib/say";

/**
 * What a page shows when it fails to load, with a retry. No more than that it failed, never the
 * error's own message: it comes from the server, and what failed there may have put anything in
 * it, as a failed database query once put its statement and values. A reference, if the failure
 * has one, is shown so that whoever runs the server can find it in the log.
 */
export function RouteError(props: ErrorComponentProps) {
	return (
		<InRootLanguage>
			<RouteErrorNotice {...props} />
		</InRootLanguage>
	);
}

function RouteErrorNotice({ error }: ErrorComponentProps) {
	const say = useSay();
	const router = useRouter();
	const reference = referenceIn(error);
	// Where whoever runs this server can be reached, when it is set up: a reference alone leaves the
	// person with nobody to give it to.
	const notice = useLegalLinks()?.notice;
	// A page opened before a release that calls code the server no longer has: the new version is
	// loaded, once for this build; if that does not help, the page says so (WEB-366).
	const olderBuild = isMissingCode(error);
	useEffect(() => {
		if (olderBuild) reloadOncePerBuild();
	}, [olderBuild]);
	if (olderBuild) {
		return (
			<Notice
				heading="h1"
				title={sayText(say, "A newer version is available")}
				action={
					<Button variant="outline" onClick={() => window.location.reload()}>
						{say("Reload the page")}
					</Button>
				}
			>
				{say("This page was opened before the update. Reload it to continue.")}
			</Notice>
		);
	}
	return (
		<Notice
			heading="h1"
			title={sayText(say, "Something went wrong")}
			action={
				<Button variant="outline" onClick={() => void router.invalidate()}>
					{say("Try again")}
				</Button>
			}
		>
			{say("This page could not be loaded.")}
			{reference && (
				<>
					{" "}
					{sayWith(
						say,
						"If it keeps happening, whoever runs this server can find it in the log under the reference {reference}.",
						{ reference: <code>{reference}</code> },
					)}
				</>
			)}
			{notice && (
				<>
					{" "}
					{sayWith(say, "Whoever runs this server can be reached through their {link}.", {
						link: (
							<a
								href={notice}
								target="_blank"
								rel="noreferrer"
								className="underline underline-offset-4"
							>
								{say("Legal notice")}
							</a>
						),
					})}
				</>
			)}
		</Notice>
	);
}
