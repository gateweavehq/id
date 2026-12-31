import { m } from "#/paraglide/messages.js";
import { baseLocale, type Locale } from "#/paraglide/runtime.js";
import { preferredLanguage } from "./preferred-language";

// A sentence with a value in it keeps `{email}` and the like where the value goes, in each language,
// so that the page can put it where the translation has it. See `sayWith` in `lib/say`.
const PLACES = {
	email: "{email}",
	inviter: "{inviter}",
	role: "{role}",
	workspace: "{workspace}",
	app: "{app}",
	host: "{host}",
};

type Message = (input: typeof PLACES, options: { locale: Locale }) => string;

/** The page's language, and its words in it by their English. See `lib/say`. */
export function loginCopy(acceptLanguage: string | null) {
	const locale: Locale = preferredLanguage(acceptLanguage);
	const words: Record<string, string> = {};
	if (locale !== baseLocale) {
		for (const message of Object.values(m) as Message[]) {
			words[message(PLACES, { locale: baseLocale })] = message(PLACES, { locale });
		}
	}
	return { locale, words };
}
