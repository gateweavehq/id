import { z } from "zod";
import { holdsWebAddress } from "../web-address";
import { comparableName } from "../workspace";

// The zod schemas of lib/workspace.ts as they were before the move to Valibot, kept only so that
// schema-parity.test.ts can hold the new ones to them. Nothing else imports this.

const NAME_LIMIT = 60;
const SLUG_LIMIT = 40;

/**
 * Control characters, and those that are there to hide or reorder text. The two joiners stay out of
 * this: Persian and the languages of India need them to spell words, and emoji to draw some.
 */
const HIDDEN_CHARACTERS = /[\p{Cc}\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

/**
 * A workspace's name goes into invitations, to addresses its members do not need to know. Letting it
 * hold a link or hidden characters would make those a way to send anyone anything from this domain,
 * and the same goes for sounding like the people who run it.
 */
export const workspaceName = z
	.string()
	.min(1, "Enter a name.")
	.max(NAME_LIMIT, `Enter a name of at most ${NAME_LIMIT} characters.`)
	.refine((name) => name === name.trim(), "A name cannot start or end with a space.")
	.refine((name) => !name.includes("://"), "A name cannot hold a link.")
	.refine((name) => !HIDDEN_CHARACTERS.test(name), "A name cannot hold control characters.")
	.refine((name) => !comparableName(name).includes("gateweave"), "A name cannot hold Gateweave.")
	.refine((name) => !holdsWebAddress(name), "A name cannot hold a link.");

/** An app's name is shown to people when they are asked about it, so it follows the same rules. */
export const appName = workspaceName;

/**
 * A group's name goes to apps in a claim, where they match on it. So it needs something to match, and
 * nothing that hides what it says.
 */
export const groupName = z
	.string()
	.min(1, "Enter a name.")
	.max(NAME_LIMIT, `Enter a name of at most ${NAME_LIMIT} characters.`)
	.refine((name) => name === name.trim(), "A name cannot start or end with a space.")
	.refine((name) => !HIDDEN_CHARACTERS.test(name), "A name cannot hold control characters.")
	.refine((name) => comparableName(name) !== "", "A name needs a letter or a digit.");

export const workspaceSlug = z
	.string()
	.regex(
		/^[a-z0-9]+(-[a-z0-9]+)*$/,
		"An address can hold lowercase letters, digits and single hyphens.",
	)
	.min(2, "Enter an address of at least 2 characters.")
	.max(SLUG_LIMIT, `Enter an address of at most ${SLUG_LIMIT} characters.`);
