// The English of a page is also the key its translation is found by (see `say`). These are for words
// with a value in them that have to stay text, such as a label or what a function returns.

/** Words in the page's language, with their `{name}`s filled in. */
export type Phrase = (words: string, values?: Record<string, string | number>) => string;

export function fill(words: string, values: Record<string, string | number> = {}): string {
	return words.replace(/\{(\w+)\}/g, (place, name: string) =>
		Object.hasOwn(values, name) ? String(values[name]) : place,
	);
}

/** For what is not on a translated page. */
export const inEnglish: Phrase = fill;
