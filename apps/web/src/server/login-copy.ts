import { m } from "#/paraglide/messages.js";
import { baseLocale, type Locale, locales, toLocale } from "#/paraglide/runtime.js";

type LanguagePreference = { weight: number; order: number };

function preferredLocale(header: string | null): Locale {
	const direct = new Map<Locale, LanguagePreference>();
	const regional = new Map<Locale, LanguagePreference>();
	let wildcardWeight = 0;
	for (const [order, range] of (header?.split(",") ?? []).entries()) {
		const match =
			/^(\*|([a-z]{1,8})(?:-[a-z0-9]{1,8})*)(?:[ \t]*;[ \t]*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(
				range.trim(),
			);
		if (!match) continue;
		const [, languageRange, primaryLanguage, quality] = match;
		const weight = Number(quality ?? 1);
		if (languageRange === "*") {
			wildcardWeight = Math.max(wildcardWeight, weight);
			continue;
		}
		const supported = toLocale(primaryLanguage);
		if (!supported) continue;
		const preferences = languageRange === primaryLanguage ? direct : regional;
		if (weight > (preferences.get(supported)?.weight ?? -1)) {
			preferences.set(supported, { weight, order });
		}
	}

	// An explicit zero still supplies a weight. Preserve header order for explicit ties.
	const wildcard = { weight: wildcardWeight, order: Infinity };
	const preferenceFor = (locale: Locale) => direct.get(locale) ?? regional.get(locale) ?? wildcard;
	let locale: Locale = baseLocale;
	let best = preferenceFor(baseLocale);
	for (const supported of locales) {
		const preference = preferenceFor(supported);
		if (
			preference.weight > best.weight ||
			(preference.weight === best.weight && preference.order < best.order)
		) {
			locale = supported;
			best = preference;
		}
	}
	return best.weight > 0 ? locale : baseLocale;
}

// A sentence with an address in it keeps `{email}` where the address goes, in each language, so
// that the page can put it where the translation has it. See `sayWith` in `lib/say`.
const PLACES = { email: "{email}" };

type Message = (input: typeof PLACES, options: { locale: Locale }) => string;

/** The page's language, and its words in it by their English. See `lib/say`. */
export function loginCopy(acceptLanguage: string | null) {
	const locale = preferredLocale(acceptLanguage);
	const words: Record<string, string> = {};
	if (locale !== baseLocale) {
		for (const message of Object.values(m) as Message[]) {
			words[message(PLACES, { locale: baseLocale })] = message(PLACES, { locale });
		}
	}
	return { locale, words };
}
