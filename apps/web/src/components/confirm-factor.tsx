import { startAuthentication } from "@simplewebauthn/browser";
import { type FormEvent, useState } from "react";
import { CARD_ROW } from "#/components/account-section";
import { LiveButton } from "#/components/live-button";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { authClient } from "#/lib/auth-client";
import { nothingHappened } from "#/lib/passkey-errors";
import { usePhrase } from "#/lib/say";
import { keepCodeDigits } from "../lib/code-input";

const COULD_NOT_CONFIRM = "That could not be confirmed. Try again, or sign out and sign in again.";

/** Past the limit a right code is refused too, so only the server's own words are true. */
function refusal(error: { status: number; message?: string | undefined }): string {
	return (error.status === 429 && error.message) || COULD_NOT_CONFIRM;
}

/**
 * Showing a second factor without leaving the page, for someone whose sign-in used only one. The
 * server writes the confirmation onto this session for ten minutes when it succeeds, and the paths
 * it opens are the ones this page gates. Everything it sends comes back through `onConfirmed`,
 * which reloads what the page shows.
 *
 * The passkey is offered first where there is one: it is the stronger proof, and the shorter
 * ceremony. The code from an authenticator app is there in either case, since losing the device a
 * passkey is on is exactly when this is needed.
 */
export function ConfirmFactor({
	hasPasskey,
	hasAuthenticator,
	onConfirmed,
}: {
	/** Whether the account holds a passkey this browser could offer. */
	hasPasskey: boolean;
	/** Whether two-factor sign-in is on, so a code can confirm. */
	hasAuthenticator: boolean;
	onConfirmed: () => Promise<void>;
}) {
	const t = usePhrase();
	const [mode, setMode] = useState<"choosing" | "code">("choosing");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function withPasskey() {
		setPending(true);
		setError(null);
		try {
			const options = await authClient.$fetch("/account/confirm-factor/passkey-options", {
				method: "POST",
			});
			if (options.error) return setError(refusal(options.error));
			const response = await startAuthentication({ optionsJSON: options.data as never });
			const verified = await authClient.$fetch("/account/confirm-factor/passkey", {
				method: "POST",
				body: { response },
			});
			if (verified.error) return setError(refusal(verified.error));
			await onConfirmed();
		} catch (failure) {
			// Closing the browser's window is a person changing their mind, not a failure to explain.
			if (!(failure instanceof Error && nothingHappened({ code: failure.name }))) {
				setError(COULD_NOT_CONFIRM);
			}
		} finally {
			setPending(false);
		}
	}

	async function withCode(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const code = String(new FormData(event.currentTarget).get("confirm-code")).trim();
		setPending(true);
		setError(null);
		try {
			const result = await authClient.$fetch("/account/confirm-factor/totp", {
				method: "POST",
				body: { code },
			});
			if (result.error) return setError(refusal(result.error));
			await onConfirmed();
		} catch {
			setError(COULD_NOT_CONFIRM);
		} finally {
			setPending(false);
		}
	}

	if (mode === "code") {
		return (
			<form onSubmit={withCode} onChange={() => setError(null)} className={`${CARD_ROW} space-y-3`}>
				<div className="space-y-2">
					<Label htmlFor="confirm-factor-code">{t("The code your authenticator app shows")}</Label>
					<Input
						id="confirm-factor-code"
						name="confirm-code"
						inputMode="numeric"
						autoComplete="one-time-code"
						pattern="[0-9]{6}"
						onInput={keepCodeDigits}
						autoFocus
						required
					/>
				</div>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{t(error)}
					</p>
				)}
				<div className="flex gap-2">
					<LiveButton type="submit" size="sm" variant="outline" disabled={pending}>
						{pending ? t("Confirming…") : t("Confirm")}
					</LiveButton>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={pending}
						onClick={() => {
							setMode("choosing");
							setError(null);
						}}
					>
						{t("Cancel")}
					</Button>
				</div>
			</form>
		);
	}

	return (
		<div className={`${CARD_ROW} space-y-3`}>
			<p className="text-sm text-muted-foreground">
				{t(
					"Confirm it is you, here, with a passkey or an authenticator code you already have — or sign out and sign in again with one.",
				)}
			</p>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{t(error)}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				{hasPasskey && (
					<LiveButton variant="outline" size="sm" disabled={pending} onClick={withPasskey}>
						{pending ? t("Confirming…") : t("Use a passkey")}
					</LiveButton>
				)}
				{hasAuthenticator && (
					<Button
						variant={hasPasskey ? "ghost" : "outline"}
						size="sm"
						disabled={pending}
						onClick={() => {
							setMode("code");
							setError(null);
						}}
					>
						{t("Use an authenticator code")}
					</Button>
				)}
			</div>
		</div>
	);
}
