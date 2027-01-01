import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { Notice } from "#/components/notice";
import { InRootLanguage } from "#/components/root-language";
import { Button } from "#/components/ui/button";
import { referenceIn } from "#/lib/error-reference";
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
		</Notice>
	);
}
