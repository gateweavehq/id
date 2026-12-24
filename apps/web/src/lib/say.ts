import { createContext, type ReactNode, useContext } from "react";

// Pages are written in English, and the sign-in page is shown in Turkish too. What it shares with
// other pages, and what the server answers, is looked up by its English words where it is shown. Words
// without a translation, and every page that has no provider, stay as they are.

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
