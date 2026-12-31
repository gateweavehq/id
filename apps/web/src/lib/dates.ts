/**
 * The pages that show dates are English unless they are translated, so their dates are English too:
 * with the browser's language a German reader saw "Signed in 26.12.2026, 18:05". The time zone stays
 * the reader's. A translated page gives its language, from `useLocale`.
 */
export const DATE_LOCALE = "en-US";

/** The locale to write dates in on a page in `language`. */
export function dateLocale(language: string | undefined): string {
	return language === "tr" ? "tr-TR" : DATE_LOCALE;
}

function formats(options: Intl.DateTimeFormatOptions) {
	const made = new Map<string, Intl.DateTimeFormat>();
	return (at: Date | string | number, language?: string): string => {
		const locale = dateLocale(language);
		const format = made.get(locale) ?? new Intl.DateTimeFormat(locale, options);
		made.set(locale, format);
		return format.format(new Date(at));
	};
}

/** "Oct 27, 2026". */
export const formatDay = formats({ dateStyle: "medium" });

/** "Oct 27, 2026, 5:31 PM". */
export const formatMoment = formats({ dateStyle: "medium", timeStyle: "short" });

/** "5:31 PM". */
export const formatClock = formats({ timeStyle: "short" });
