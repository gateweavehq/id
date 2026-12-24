import { createContext, type ReactNode, useContext, useMemo } from "react";
import { SayProvider, sayIn } from "#/lib/say";

const LocaleContext = createContext<string | undefined>(undefined);

/** The language a page is shown in, for its `lang`, when it is translated. */
export function useLocale(): string | undefined {
	return useContext(LocaleContext);
}

/** Shows what it holds in the language of `copy`, from `getLoginCopy`. See `lib/say`. */
export function Translated({
	copy,
	children,
}: {
	copy: { locale: string; words: Record<string, string> };
	children: ReactNode;
}) {
	const say = useMemo(() => sayIn(copy.words), [copy.words]);
	return (
		<LocaleContext.Provider value={copy.locale}>
			<SayProvider value={say}>{children}</SayProvider>
		</LocaleContext.Provider>
	);
}
