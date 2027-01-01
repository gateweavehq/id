import { useLegalLinks } from "#/components/legal-links";
import { sayWith, useSay } from "#/lib/say";

/**
 * For somebody without their authenticator app and without a recovery code: only a person can help,
 * and only once they have checked who is asking. Says so, and where to write, when the server says
 * where (its legal notice). Without one it shows nothing, as before.
 */
export function NoRecoveryCode() {
	const say = useSay();
	const notice = useLegalLinks()?.notice;
	if (!notice) return null;
	return (
		<p className="text-center text-sm text-muted-foreground">
			{sayWith(
				say,
				"No recovery code either? Only whoever runs this server can let you back in, once a person there has checked that it is you. Write to them through their {link}.",
				{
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
				},
			)}
		</p>
	);
}
