import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { AccountCard, CARD_FORM } from "#/components/account-section";
import { ConfirmFactor } from "#/components/confirm-factor";
import { LiveButton } from "#/components/live-button";
import { QrCode } from "#/components/qr-code";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { useCopy } from "#/components/use-copy";
import { authClient } from "#/lib/auth-client";
import { usePhrase } from "#/lib/say";
import {
	TWO_FACTORS_TO_ADD_AN_AUTHENTICATOR,
	TWO_FACTORS_TO_CHANGE_TWO_FACTOR,
} from "#/lib/sign-in-method";
import { keepCodeDigits } from "../lib/code-input";

/** What this section is doing, along with what only exists for as long as it is on the screen. */
type Step =
	| { name: "resting" }
	| { name: "asking-password"; action: "turn-on" | "new-codes" | "turn-off" }
	| { name: "confirming"; uri: string; recoveryCodes: string[] }
	| { name: "showing-codes"; recoveryCodes: string[]; turnedOn: boolean };

const WRONG_PASSWORD = "INVALID_PASSWORD";
const NOT_DONE = "That did not work. Please try again.";

function messageOf(error: object & { message?: string | undefined }): string {
	if ("code" in error && error.code === WRONG_PASSWORD) return "That password is wrong.";
	return error.message ?? NOT_DONE;
}

const PASSWORD_ACTIONS = {
	"turn-on": { label: "Continue", pending: "Checking…", variant: "default" },
	"new-codes": { label: "Replace my recovery codes", pending: "Replacing…", variant: "default" },
	"turn-off": { label: "Turn off", pending: "Turning off…", variant: "destructive" },
} as const;

/**
 * Asks for a code from an authenticator app when someone signs in with their password. A passkey has
 * two factors of its own and GitHub has its own sign-in, so neither asks, which is why only someone
 * with a password sees this. See "Two-factor sign-in" in docs/architecture.md.
 *
 * Turning it off and replacing the recovery codes take a sign-in that used a second factor, and so
 * does turning it on for someone with a passkey. The server refuses any other, and this says so in
 * place of the buttons.
 */
export function AccountTwoFactor({
	enabled,
	email,
	signedInWithTwoFactors,
	factorConfirmed,
	hasPasskey,
}: {
	enabled: boolean;
	email: string;
	/** Whether this session was made with a passkey, or a password and a code. */
	signedInWithTwoFactors: boolean;
	/** Whether this session confirmed a second factor within the last ten minutes. */
	factorConfirmed: boolean;
	/** Whether the account holds a passkey, which the confirmation can offer. */
	hasPasskey: boolean;
}) {
	const t = usePhrase();
	const router = useRouter();
	const [step, setStep] = useState<Step>({ name: "resting" });
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	function goTo(next: Step) {
		setStep(next);
		setError(null);
	}

	async function withPassword(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (step.name !== "asking-password") return;
		const password = String(new FormData(event.currentTarget).get("password"));
		setPending(true);
		setError(null);
		try {
			switch (step.action) {
				case "turn-on": {
					const result = await authClient.twoFactor.enable({ password });
					if (result.error) return setError(messageOf(result.error));
					// For the types: nothing here asks for the other method, and the server refuses it.
					if (result.data.method !== "totp") return setError(NOT_DONE);
					return goTo({
						name: "confirming",
						uri: result.data.totpURI,
						recoveryCodes: result.data.backupCodes,
					});
				}
				case "new-codes": {
					const result = await authClient.twoFactor.generateBackupCodes({ password });
					if (result.error) return setError(messageOf(result.error));
					return goTo({
						name: "showing-codes",
						recoveryCodes: result.data.backupCodes,
						turnedOn: false,
					});
				}
				case "turn-off": {
					const result = await authClient.twoFactor.disable({ password });
					if (result.error) return setError(messageOf(result.error));
					goTo({ name: "resting" });
					return await router.invalidate();
				}
			}
		} catch {
			setError(NOT_DONE);
		} finally {
			setPending(false);
		}
	}

	async function confirm(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (step.name !== "confirming") return;
		const code = String(new FormData(event.currentTarget).get("code")).trim();
		setPending(true);
		setError(null);
		try {
			const result = await authClient.twoFactor.verifyTotp({ code });
			if (result.error) {
				return setError(
					"That code is wrong. Check the time on your device, and try the next one if it is about to change.",
				);
			}
			goTo({ name: "showing-codes", recoveryCodes: step.recoveryCodes, turnedOn: true });
			// This replaced the session, and with it what the rest of the page shows.
			await router.invalidate();
		} catch {
			setError(NOT_DONE);
		} finally {
			setPending(false);
		}
	}

	return (
		<AccountCard
			id="two-factor-heading"
			title={t("Two-factor sign-in")}
			aside={
				enabled &&
				step.name === "resting" && <span className="text-xs text-muted-foreground">{t("On")}</span>
			}
		>
			{step.name === "resting" && (
				<Resting
					enabled={enabled}
					mayChange={signedInWithTwoFactors || factorConfirmed}
					hasPasskey={hasPasskey}
					confirmation={
						!(signedInWithTwoFactors || factorConfirmed) && (enabled || hasPasskey) ? (
							<ConfirmFactor
								hasPasskey={hasPasskey}
								hasAuthenticator={enabled}
								onConfirmed={async () => {
									await router.invalidate();
								}}
							/>
						) : null
					}
					onChoose={(action) => goTo({ name: "asking-password", action })}
				/>
			)}

			{step.name === "asking-password" && (
				// A mistake is about what was typed, so it goes once that changes.
				<form onSubmit={withPassword} onChange={() => setError(null)} className={CARD_FORM}>
					{step.action === "turn-off" && (
						<p className="text-sm text-muted-foreground">
							{t(
								"Your password alone will sign you in, and your recovery codes stop working. Apps you are signed in to stay signed in, unless their workspace requires two-factor sign-in.",
							)}
						</p>
					)}
					{step.action === "new-codes" && (
						<p className="text-sm text-muted-foreground">
							{t("Your old recovery codes stop working, and you get ten new ones.")}
						</p>
					)}
					{/* Tells a password manager which account this password belongs to. */}
					<input
						type="email"
						name="username"
						autoComplete="username"
						value={email}
						readOnly
						hidden
					/>
					<div className="space-y-2">
						<Label htmlFor="two-factor-password">{t("Your password")}</Label>
						<Input
							id="two-factor-password"
							name="password"
							type="password"
							autoComplete="current-password"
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
						<LiveButton
							type="submit"
							size="sm"
							variant={PASSWORD_ACTIONS[step.action].variant}
							disabled={pending}
						>
							{t(
								pending
									? PASSWORD_ACTIONS[step.action].pending
									: PASSWORD_ACTIONS[step.action].label,
							)}
						</LiveButton>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={pending}
							onClick={() => goTo({ name: "resting" })}
						>
							{t("Cancel")}
						</Button>
					</div>
				</form>
			)}

			{step.name === "confirming" && (
				<form onSubmit={confirm} onChange={() => setError(null)} className={CARD_FORM}>
					<p className="text-sm text-muted-foreground">
						{t(
							"Scan this with an authenticator app, such as 1Password, Google Authenticator or Aegis.",
						)}
					</p>
					<QrCode text={step.uri} label={t("A QR code for your authenticator app")} />
					<SetupKey uri={step.uri} />
					<div className="space-y-2">
						<Label htmlFor="two-factor-code">{t("The code your app shows")}</Label>
						<Input
							id="two-factor-code"
							name="code"
							inputMode="numeric"
							autoComplete="one-time-code"
							pattern="[0-9]{6}"
							onInput={keepCodeDigits}
							required
						/>
					</div>
					{error && (
						<p role="alert" className="text-sm text-destructive">
							{t(error)}
						</p>
					)}
					<div className="flex gap-2">
						<LiveButton type="submit" size="sm" disabled={pending}>
							{pending ? t("Turning on…") : t("Turn on")}
						</LiveButton>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={pending}
							onClick={() => goTo({ name: "resting" })}
						>
							{t("Cancel")}
						</Button>
					</div>
				</form>
			)}

			{step.name === "showing-codes" && (
				<RecoveryCodes
					codes={step.recoveryCodes}
					turnedOn={step.turnedOn}
					onDone={async () => {
						goTo({ name: "resting" });
						// The activity below: what this did is written just after the response, so the look
						// taken when the codes appeared can have missed it.
						await router.invalidate();
					}}
				/>
			)}
		</AccountCard>
	);
}

function Resting({
	enabled,
	mayChange,
	hasPasskey,
	confirmation,
	onChoose,
}: {
	enabled: boolean;
	mayChange: boolean;
	hasPasskey: boolean;
	/** The inline confirmation offered in place of the buttons a one-factor sign-in cannot use. */
	confirmation: React.ReactNode;
	onChoose: (action: "turn-on" | "new-codes" | "turn-off") => void;
}) {
	const t = usePhrase();
	if (!enabled) {
		return (
			<div className="space-y-3 p-4">
				<p className="text-sm text-muted-foreground">
					{t(
						"Ask for a code from an authenticator app whenever you sign in with your password, so that your password alone is not enough. A passkey already takes two factors, and GitHub has its own sign-in, so neither asks.",
					)}
				</p>
				{mayChange || !hasPasskey ? (
					<Button variant="outline" size="sm" onClick={() => onChoose("turn-on")}>
						{t("Turn on")}
					</Button>
				) : (
					<>
						<p className="text-sm text-muted-foreground">
							{t(TWO_FACTORS_TO_ADD_AN_AUTHENTICATOR.message)}
						</p>
						{confirmation}
					</>
				)}
			</div>
		);
	}
	return (
		<div className="space-y-3 p-4">
			<p className="text-sm text-muted-foreground">
				{t(
					"Signing in with your password asks for a code from your authenticator app. Passkeys and GitHub do not ask.",
				)}
			</p>
			{mayChange ? (
				<div className="flex flex-wrap gap-2">
					<Button variant="outline" size="sm" onClick={() => onChoose("new-codes")}>
						{t("New recovery codes")}
					</Button>
					<Button variant="ghost" size="sm" onClick={() => onChoose("turn-off")}>
						{t("Turn off")}
					</Button>
				</div>
			) : (
				<>
					<p className="text-sm text-muted-foreground">
						{t(TWO_FACTORS_TO_CHANGE_TWO_FACTOR.message)}
					</p>
					{confirmation}
				</>
			)}
		</div>
	);
}

/** For a person who cannot scan, such as someone whose authenticator is on this device. */
function SetupKey({ uri }: { uri: string }) {
	const t = usePhrase();
	const secret = URL.canParse(uri) ? new URL(uri).searchParams.get("secret") : null;
	if (!secret) return null;
	return (
		<details className="text-sm text-muted-foreground">
			<summary className="cursor-pointer">{t("Can't scan it?")}</summary>
			<p className="mt-2">{t("Add an account by hand, with this key:")}</p>
			<code
				data-testid="two-factor-key"
				className="mt-1 block break-all font-mono text-xs text-foreground"
			>
				{secret}
			</code>
		</details>
	);
}

/** Saves the codes as a file, for someone with nowhere to paste them. */
function download(codes: string[]) {
	const file = URL.createObjectURL(new Blob([`${codes.join("\n")}\n`], { type: "text/plain" }));
	const link = document.createElement("a");
	link.href = file;
	link.download = "gateweave-id-recovery-codes.txt";
	link.click();
	// Once the browser has started reading it, which it does not do within the click.
	setTimeout(() => URL.revokeObjectURL(file), 1000);
}

function RecoveryCodes({
	codes,
	turnedOn,
	onDone,
}: {
	codes: string[];
	turnedOn: boolean;
	onDone: () => void;
}) {
	const t = usePhrase();
	const { state: copied, copy } = useCopy(codes.join("\n"));

	return (
		<div className={CARD_FORM}>
			{turnedOn && (
				<p role="status" className="text-sm">
					{t(
						"Two-factor sign-in is on. Apps you are signed in to stay signed in. From your next sign-in with your password, a code is asked for too.",
					)}
				</p>
			)}
			<p className="text-sm text-muted-foreground">
				{t(
					"Save these recovery codes somewhere safe. Each one signs you in once if you lose your authenticator app, and nobody can show them to you again. Without them or another way to sign in, getting back into this account takes whoever runs this service.",
				)}
			</p>
			<ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm">
				{codes.map((code) => (
					<li key={code} data-testid="recovery-code" className="break-all">
						{code}
					</li>
				))}
			</ul>
			{copied === "failed" && (
				<p role="alert" className="text-sm text-destructive">
					{t(
						"Your browser did not let this page copy them. Select the codes and copy them yourself, or download them.",
					)}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				<Button type="button" variant="outline" size="sm" onClick={copy}>
					{copied === "yes" ? t("Copied") : t("Copy")}
				</Button>
				<Button type="button" variant="outline" size="sm" onClick={() => download(codes)}>
					{t("Download")}
				</Button>
				<Button type="button" size="sm" onClick={onDone}>
					{t("I have saved them")}
				</Button>
			</div>
		</div>
	);
}
