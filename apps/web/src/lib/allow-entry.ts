import * as v from "valibot";
import { check, email, maxLength, pipe, string } from "./schema";

/** "Who may make an account" in docs/architecture.md: how many entries the owner's list holds. */
export const MAX_ALLOW_ENTRIES = 5000;
export const MAX_ALLOW_NOTE = 200;

const address = email();

/**
 * One line of the owner's sign-up list: a whole address, or a domain written with a leading `@`, which
 * covers addresses at exactly that domain and not its subdomains. Always lowercase, since the
 * database compares the list with a lowercased address.
 */
export const allowEntry = pipe(
	string(),
	v.trim(),
	v.toLowerCase(),
	maxLength(254, "Enter an email address, or a domain such as @example.com."),
	check(
		(value: string) => v.is(address, value.startsWith("@") ? `x${value}` : value),
		"Enter an email address, or a domain such as @example.com.",
	),
);

/** The owner's own words about why an entry is there. Empty is none. */
export const allowNote = v.nullish(
	pipe(
		string(),
		v.trim(),
		maxLength(MAX_ALLOW_NOTE, `Keep the note to ${MAX_ALLOW_NOTE} characters.`),
		v.transform((value: string) => (value === "" ? null : value)),
	),
	// Left out of a body, it is still there, as none.
	null,
);

/** Whether an entry names a domain and not one address. */
export function isDomainEntry(entry: string): boolean {
	return entry.startsWith("@");
}
