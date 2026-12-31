// Without the message runtime: the mails are written where it is not built.

/** The same as `locales` in `project.inlang/settings.json`; `login-copy.ts` fails to type-check without. */
const LANGUAGES = ["en", "tr"] as const;
export type Language = (typeof LANGUAGES)[number];
const BASE: Language = "en";

type LanguagePreference = { weight: number; order: number };

/** The language of a page or a mail, from the browser's `Accept-Language`. English without one. */
export function preferredLanguage(header: string | null | undefined): Language {
	const direct = new Map<Language, LanguagePreference>();
	const regional = new Map<Language, LanguagePreference>();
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
		const supported = LANGUAGES.find((each) => each === primaryLanguage?.toLowerCase());
		if (!supported) continue;
		const preferences = languageRange === primaryLanguage ? direct : regional;
		if (weight > (preferences.get(supported)?.weight ?? -1)) {
			preferences.set(supported, { weight, order });
		}
	}

	// An explicit zero still supplies a weight. Preserve header order for explicit ties.
	const wildcard = { weight: wildcardWeight, order: Infinity };
	const preferenceFor = (language: Language) =>
		direct.get(language) ?? regional.get(language) ?? wildcard;
	let chosen: Language = BASE;
	let best = preferenceFor(BASE);
	for (const supported of LANGUAGES) {
		const preference = preferenceFor(supported);
		if (
			preference.weight > best.weight ||
			(preference.weight === best.weight && preference.order < best.order)
		) {
			chosen = supported;
			best = preference;
		}
	}
	return best.weight > 0 ? chosen : BASE;
}
