import { useState } from "react";

/**
 * Copying can be refused, and a page without https has no clipboard at all. Show-once secrets need
 * that refusal said out loud rather than looking copied.
 */
export function useCopy(text: string) {
	const [state, setState] = useState<"no" | "yes" | "failed">("no");

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			setState("yes");
		} catch {
			setState("failed");
		}
	}

	return { state, copy };
}
