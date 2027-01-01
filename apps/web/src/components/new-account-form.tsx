import { type FormEvent, useState } from "react";
import { LiveButton } from "#/components/live-button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { REQUEST_NOT_SENT } from "#/lib/request-failure";
import { useSay } from "#/lib/say";

/** The longest password the server takes. */
const MAX_PASSWORD = 128;

/**
 * What is wrong with a password before it is sent. The fields themselves have no longest length: a
 * browser cuts what is pasted there without a word, and the account gets another password than meant.
 */
export function passwordFault(password: string, repeated: string): string | null {
	if (password.length > MAX_PASSWORD) return "Password too long";
	return password === repeated ? null : "The passwords do not match";
}

export interface NewAccount {
	name: string;
	email: string;
	newPassword: string;
}

/**
 * An account's name and password in one go, for the ways in that have no code to wait for. `submit`
 * answers with what went wrong, and otherwise the form stays busy while the page moves on.
 */
export function NewAccountForm({
	askAddress = false,
	action,
	submit,
}: {
	askAddress?: boolean;
	action: string;
	submit: (person: NewAccount) => Promise<string | null>;
}) {
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const say = useSay();

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const newPassword = String(form.get("password"));
		const fault = passwordFault(newPassword, String(form.get("confirm")));
		if (fault) {
			setError(fault);
			return;
		}
		setPending(true);
		setError(null);
		let failure: string | null;
		try {
			failure = await submit({
				name: String(form.get("name")).trim(),
				email: String(form.get("email") ?? "").trim(),
				newPassword,
			});
		} catch {
			failure = REQUEST_NOT_SENT;
		}
		if (failure) {
			setPending(false);
			setError(failure);
		}
	}

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<div className="space-y-2">
				<Label htmlFor="name">{say("Name")}</Label>
				<Input id="name" name="name" autoComplete="name" maxLength={100} required />
			</div>
			{askAddress && (
				<div className="space-y-2">
					<Label htmlFor="email">{say("Email")}</Label>
					<Input id="email" name="email" type="email" autoComplete="email" required />
				</div>
			)}
			<div className="space-y-2">
				<Label htmlFor="password">{say("Password")}</Label>
				<Input
					id="password"
					name="password"
					type="password"
					autoComplete="new-password"
					minLength={8}
					aria-describedby="password-hint"
					required
				/>
				<p id="password-hint" className="text-xs text-muted-foreground">
					{say("At least 8 characters.")}
				</p>
			</div>
			<div className="space-y-2">
				<Label htmlFor="confirm">{say("Repeat it")}</Label>
				<Input
					id="confirm"
					name="confirm"
					type="password"
					autoComplete="new-password"
					minLength={8}
					required
				/>
			</div>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{say(error)}
				</p>
			)}
			<LiveButton type="submit" className="w-full" pending={pending}>
				{say(action)}
			</LiveButton>
		</form>
	);
}
