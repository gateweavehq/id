import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { CARD_FORM, CARD_ROW } from "#/components/account-section";
import { ConfirmFactor } from "#/components/confirm-factor";
import { LiveButton } from "#/components/live-button";
import { Status } from "#/components/status";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { authClient } from "#/lib/auth-client";
import { usePhrase } from "#/lib/say";
import { keepCodeDigits } from "../lib/code-input";

export interface EmailChange {
	hasPassword: boolean;
	hasPasskey: boolean;
	hasAuthenticator: boolean;
	/** Whether this session confirmed a second factor in the last ten minutes. */
	factorConfirmed: boolean;
}

const FAILED = "Your address could not be changed. Please try again.";

function messageOf(error: { code?: string | undefined; message?: string | undefined }) {
	if (error.code === "SESSION_NOT_FRESH") {
		return "Sign out and sign in again, then change your address.";
	}
	return error.message ?? FAILED;
}

/**
 * Changing the address: confirm it is you, name the new one, enter the code sent there. The server
 * holds every step to the same rules, whatever this shows.
 */
export function AccountEmail({
	hasPassword,
	hasPasskey,
	hasAuthenticator,
	factorConfirmed,
}: EmailChange) {
	const t = usePhrase();
	const router = useRouter();
	const [step, setStep] = useState<"closed" | "address" | "code" | "done">("closed");
	const [to, setTo] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const mustConfirm = (hasPasskey || hasAuthenticator) && !factorConfirmed;

	async function send(path: string, body: Record<string, string>, next: "code" | "done") {
		setPending(true);
		setError(null);
		try {
			const result = await authClient.$fetch(path, { method: "POST", body });
			if (result.error) {
				// The confirmation ran out: what the page knows is read again, and asks for another.
				if (result.error.status === 403) await router.invalidate();
				setError(messageOf(result.error));
				return;
			}
			setStep(next);
			if (next === "done") await router.invalidate();
		} catch {
			setError(FAILED);
		} finally {
			setPending(false);
		}
	}

	function ask(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const email = String(form.get("new-email")).trim();
		const password = String(form.get("email-password") ?? "");
		setTo(email);
		void send("/account/email/request", { email, ...(hasPassword && { password }) }, "code");
	}

	function confirm(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const code = String(new FormData(event.currentTarget).get("email-code")).trim();
		void send("/account/email/confirm", { code }, "done");
	}

	function cancel() {
		setStep("closed");
		setError(null);
	}

	if (step === "closed" || step === "done") {
		return (
			<div className={`${CARD_ROW} space-y-2`}>
				<Status shown={step === "done"} className="text-sm text-muted-foreground">
					{t("Your address was changed. Every other session is signed out.")}
				</Status>
				<Button variant="outline" size="sm" onClick={() => setStep("address")}>
					{t("Change email address")}
				</Button>
			</div>
		);
	}

	const alert = error && (
		<p role="alert" className="text-sm text-destructive">
			{t(error)}
		</p>
	);

	if (mustConfirm) {
		return (
			<>
				{alert && <div className={CARD_ROW}>{alert}</div>}
				<ConfirmFactor
					hasPasskey={hasPasskey}
					hasAuthenticator={hasAuthenticator}
					onConfirmed={async () => {
						setError(null);
						await router.invalidate();
					}}
				/>
			</>
		);
	}

	if (step === "code") {
		return (
			<form key="code" onSubmit={confirm} className={CARD_FORM}>
				<p role="status" className="text-sm text-muted-foreground">
					{t(
						"Enter the code sent to {to}. Your address stays as it is until you do. No code arrives at an address that already has an account.",
						{ to },
					)}
				</p>
				<div className="space-y-2">
					<Label htmlFor="email-code">{t("Code")}</Label>
					<Input
						id="email-code"
						name="email-code"
						inputMode="numeric"
						autoComplete="one-time-code"
						pattern="[0-9]{6}"
						onInput={keepCodeDigits}
						autoFocus
						required
					/>
				</div>
				{alert}
				<div className="flex gap-2">
					<LiveButton type="submit" size="sm" variant="outline" pending={pending}>
						{pending ? t("Changing…") : t("Change address")}
					</LiveButton>
					<Button type="button" variant="ghost" size="sm" pending={pending} onClick={cancel}>
						{t("Cancel")}
					</Button>
				</div>
			</form>
		);
	}

	return (
		<form key="address" onSubmit={ask} className={CARD_FORM}>
			<div className="space-y-2">
				<Label htmlFor="new-email">{t("New email address")}</Label>
				<Input id="new-email" name="new-email" type="email" autoComplete="email" required />
			</div>
			{hasPassword && (
				<div className="space-y-2">
					<Label htmlFor="email-password">{t("Your password")}</Label>
					<Input
						id="email-password"
						name="email-password"
						type="password"
						autoComplete="current-password"
						required
					/>
				</div>
			)}
			{alert}
			<div className="flex gap-2">
				<LiveButton type="submit" size="sm" variant="outline" pending={pending}>
					{pending ? t("Sending…") : t("Send a code")}
				</LiveButton>
				<Button type="button" variant="ghost" size="sm" pending={pending} onClick={cancel}>
					{t("Cancel")}
				</Button>
			</div>
		</form>
	);
}
