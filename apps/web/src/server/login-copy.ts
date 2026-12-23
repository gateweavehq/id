import {
	login_email,
	login_forgot_password,
	login_heading,
	login_password,
	login_submit,
} from "#/paraglide/messages.js";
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

export function loginCopy(acceptLanguage: string | null) {
	const locale = preferredLocale(acceptLanguage);
	const options = { locale };
	return {
		locale,
		heading: login_heading({}, options),
		email: login_email({}, options),
		password: login_password({}, options),
		forgotPassword: login_forgot_password({}, options),
		submit: login_submit({}, options),
	};
}
