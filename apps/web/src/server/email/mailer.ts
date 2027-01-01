import * as v from "valibot";
import { email as emailSchema } from "#/lib/schema";

/** One message to one person. Both bodies are sent: some mail clients show only text. */
export interface Email {
	to: string;
	subject: string;
	text: string;
	html: string;
	/**
	 * A password reset link or a sign-up code: the way back in for someone who asked. Counted apart
	 * from every other email to the address, so no other email can use up what is left for one.
	 */
	wayIn?: true;
	/** A code that does not count with the ways in, such as the one for a change of address. */
	code?: true;
	/**
	 * Tells someone of a change to their own account, or of tries made in it. Counted apart from the
	 * emails anyone else can start, so that none of those can use up what is left for one.
	 */
	notice?: true;
	/** An invitation, whose sender is told nothing when it cannot be sent. */
	invitation?: true;
	/** The id of the invitation it is about, for the log of one that could not be sent. */
	ref?: string;
}

export interface Mailer {
	send(email: Email): Promise<void>;
}

const address = emailSchema();

/**
 * Reads a sender written as `Name <address>` or as a bare address. Undefined when it is neither,
 * so a typo turns email off instead of failing every send.
 */
export function parseSender(value: string): string | EmailAddress | undefined {
	const named = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(value);
	const email = (named ? named[2] : value)?.trim() ?? "";
	if (!v.is(address, email)) return undefined;
	const name = named?.[1]?.replace(/^"|"$/g, "").trim();
	return name ? { name, email } : email;
}

/**
 * Sends through a Cloudflare Email Service binding. Email is optional for self-hosters, so
 * without a binding or a sender this returns undefined and ID runs with email off.
 */
export function createMailer(
	binding: SendEmail | undefined,
	from: string | undefined,
): Mailer | undefined {
	if (!binding || !from) return undefined;
	const sender = parseSender(from);
	if (!sender) {
		console.error("email: EMAIL_FROM is not an email address, so email is off");
		return undefined;
	}
	return {
		async send({ to, subject, text, html }) {
			await binding.send({ from: sender, to, subject, text, html });
		},
	};
}
