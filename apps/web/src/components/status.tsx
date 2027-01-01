import type { ReactNode } from "react";

/**
 * A result a screen reader reads when it comes ("Saved.", "Invitation sent"). The live region is
 * there from the start and only its text changes: one made together with its text is often not
 * read at all. Its words are shown only while `shown`.
 */
export function Status({
	shown,
	className,
	children,
}: {
	shown: boolean;
	className?: string;
	children: ReactNode;
}) {
	return (
		<p role="status" className={shown ? className : "sr-only"}>
			{shown ? children : null}
		</p>
	);
}
