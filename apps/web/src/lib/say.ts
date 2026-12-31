import {
	createContext,
	createElement,
	Fragment,
	type ReactNode,
	useCallback,
	useContext,
} from "react";
import { fill, type Phrase } from "./phrase";

// Pages are written in English. Those around signing in and the account page are shown in Turkish
// too. What they share with other pages, and what the server answers, is looked up by its English
// words where it is shown. Words without a translation, and every page that has no provider, stay as
// they are.

export type Say = (words: ReactNode) => ReactNode;

export function sayIn(translations: Readonly<Record<string, string>>): Say {
	return (words) =>
		typeof words === "string" && Object.hasOwn(translations, words) ? translations[words] : words;
}

const SayContext = createContext<Say>((words) => words);

export const SayProvider = SayContext.Provider;

export function useSay(): Say {
	return useContext(SayContext);
}

/** `say` for words that must be text, with their values filled in. See `lib/phrase`. */
export function usePhrase(): Phrase {
	const say = useSay();
	return useCallback<Phrase>((words, values) => fill(sayText(say, words), values), [say]);
}

/** Words that must stay text, such as a document's title. */
export function sayText(say: Say, words: string): string {
	const said = say(words);
	return typeof said === "string" ? said : words;
}

/**
 * A sentence with a value in it, such as `If {email} has an account, …`. The value goes where the
 * translation puts it, as the word order is not the same in every language.
 */
export function sayWith(say: Say, words: string, values: Record<string, ReactNode>): ReactNode {
	return sayText(say, words)
		.split(/(\{\w+\})/)
		.map((part, index) => {
			const name = /^\{(\w+)\}$/.exec(part)?.[1];
			const value = name === undefined ? part : (values[name] ?? part);
			return createElement(Fragment, { key: index }, value);
		});
}
