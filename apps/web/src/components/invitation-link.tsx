import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { useCopy } from "#/components/use-copy";
import { usePhrase } from "#/lib/say";
import { invitationPath, type PendingInvitation } from "#/lib/workspace";

/**
 * The link an invitation's email carries, for when that email does not arrive. It opens the
 * invitation only for an account that has proven the address, so it lets nobody else in.
 */
export function InvitationLink({
	invitation,
	origin,
}: {
	invitation: PendingInvitation;
	origin: string;
}) {
	const t = usePhrase();
	const { email } = invitation;
	const link = `${origin}${invitationPath(invitation)}`;
	const { state, copy } = useCopy(link, 2000);
	return (
		<>
			<Button
				variant="ghost"
				size="sm"
				className="shrink-0"
				aria-label={t("Copy the link of the invitation to {email}", { email })}
				onClick={copy}
			>
				{state === "yes" ? t("Copied") : t("Copy link")}
			</Button>
			{state === "failed" && (
				<div className="order-last w-full space-y-2">
					<p role="alert" className="text-sm text-destructive">
						{t("Your browser could not copy the {name}. Select it and copy it manually.", {
							name: t("link"),
						})}
					</p>
					<Input
						readOnly
						value={link}
						aria-label={t("The link of the invitation to {email}", { email })}
						className="font-mono text-base md:text-xs"
						onFocus={(event) => event.currentTarget.select()}
					/>
				</div>
			)}
		</>
	);
}
