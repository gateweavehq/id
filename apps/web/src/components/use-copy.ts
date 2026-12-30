import { useEffect, useRef, useState } from "react";

/**
 * Copying can be refused, and a page without https has no clipboard at all. Show-once secrets need
 * that refusal said out loud rather than looking copied.
 */
export function useCopy(text: string, copiedForMs?: number) {
	const [state, setState] = useState<"no" | "yes" | "failed">("no");

	// Permission prompts can settle out of order. Only the latest attempt owns the feedback.
	const latest = useRef(0);
	const timer = useRef<number | undefined>(undefined);
	useEffect(() => {
		return () => {
			latest.current++;
			window.clearTimeout(timer.current);
		};
	}, []);

	async function copy() {
		const attempt = ++latest.current;
		window.clearTimeout(timer.current);
		setState("no");
		try {
			await navigator.clipboard.writeText(text);
			if (attempt !== latest.current) return;
			setState("yes");
			if (copiedForMs) {
				timer.current = window.setTimeout(() => setState("no"), copiedForMs);
			}
		} catch {
			if (attempt === latest.current) setState("failed");
		}
	}

	return { state, copy };
}
