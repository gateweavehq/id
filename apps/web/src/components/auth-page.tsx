import { type ReactNode, useEffect, useRef } from "react";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { useLocale } from "#/components/translated";
import { useSay } from "#/lib/say";

/** Set once a page of this kind was shown: a later one replaced it, not the first load. */
let arrived = false;

/** The narrow centered column of the pages around signing in. */
export function AuthPage({
	title,
	description,
	children,
	agreeing,
}: {
	title: string;
	description?: ReactNode;
	children: ReactNode;
	/** Where an account can be made: see `LegalLinks`. */
	agreeing?: boolean;
}) {
	const legal = useLegalLinks();
	// In the page's language where it is translated (`Translated`); as written everywhere else.
	const say = useSay();
	const locale = useLocale();
	const heading = useRef<HTMLHeadingElement>(null);
	const shown = useRef<string | null>(null);
	useEffect(() => {
		const before = shown.current;
		shown.current = title;
		// A step of the page ("Check your email", "Password changed") takes the place of the form
		// whose button had the focus: the new heading gets it, so it is read, and Tab goes on from
		// there. Not on arriving at the page, which is the browser's to place.
		const lost = document.activeElement === null || document.activeElement === document.body;
		if ((before !== null && before !== title) || (before === null && arrived && lost)) {
			heading.current?.focus();
		}
		arrived = true;
	}, [title]);
	return (
		<main lang={locale ?? "en"} className="flex min-h-svh items-center justify-center p-6">
			<div className="w-full max-w-sm space-y-6">
				<div className="space-y-1.5">
					<h1
						ref={heading}
						tabIndex={-1}
						className="text-xl font-semibold tracking-tight focus-visible:outline-none"
					>
						{say(title)}
					</h1>
					{description && <p className="text-sm text-muted-foreground">{say(description)}</p>}
				</div>
				{children}
				<LegalLinks links={legal} agreeing={agreeing} />
			</div>
		</main>
	);
}
