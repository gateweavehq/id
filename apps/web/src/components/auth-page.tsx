import type { ReactNode } from "react";
import { LegalLinks, useLegalLinks } from "#/components/legal-links";
import { useLocale } from "#/components/translated";
import { useSay } from "#/lib/say";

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
	return (
		<main lang={locale} className="flex min-h-svh items-center justify-center p-6">
			<div className="w-full max-w-sm space-y-6">
				<div className="space-y-1.5">
					<h1 className="text-xl font-semibold tracking-tight">{say(title)}</h1>
					{description && <p className="text-sm text-muted-foreground">{say(description)}</p>}
				</div>
				{children}
				<LegalLinks links={legal} agreeing={agreeing} />
			</div>
		</main>
	);
}
