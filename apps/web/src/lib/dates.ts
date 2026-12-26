/**
 * The pages that show dates are English, so their dates are English too: with the browser's language
 * a German reader saw "Signed in 26.12.2026, 18:05". The time zone stays the reader's.
 */
export const DATE_LOCALE = "en-US";

const day = new Intl.DateTimeFormat(DATE_LOCALE, { dateStyle: "medium" });
const moment = new Intl.DateTimeFormat(DATE_LOCALE, { dateStyle: "medium", timeStyle: "short" });
const clock = new Intl.DateTimeFormat(DATE_LOCALE, { timeStyle: "short" });

/** "Oct 27, 2026". */
export function formatDay(at: Date | string | number): string {
	return day.format(new Date(at));
}

/** "Oct 27, 2026, 5:31 PM". */
export function formatMoment(at: Date | string | number): string {
	return moment.format(new Date(at));
}

/** "5:31 PM". */
export function formatClock(at: Date | string | number): string {
	return clock.format(new Date(at));
}
