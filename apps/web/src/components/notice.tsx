import type { ReactNode } from "react";

/** A centered message that replaces a page, for empty, missing or unavailable content. */
export function Notice({
	title,
	children,
	action,
	heading: Heading = "h2",
}: {
	title: string;
	children?: ReactNode;
	action?: ReactNode;
	/** `h1` where the notice is the whole page, so that it has a heading to find. */
	heading?: "h1" | "h2";
}) {
	return (
		<div className="flex h-full min-h-80 items-center justify-center p-6">
			<div className="max-w-sm space-y-3 text-center">
				<Heading className="text-base font-medium">{title}</Heading>
				{children && <div className="text-sm text-muted-foreground">{children}</div>}
				{action && <div className="pt-2">{action}</div>}
			</div>
		</div>
	);
}
