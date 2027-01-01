/**
 * After a release an open page may call code the server no longer has: a server function that was
 * renamed or removed answers "Server function info not found", and the page's own code files are
 * gone. "Try again" repeated the same call. The page now loads itself new once per build it runs:
 * a reload that lands on the same build does not reload again.
 */

const KEY = "id:reloaded-for-build";

const MISSING_CODE = [
	"Server function info not found",
	"Failed to fetch dynamically imported module",
	"Importing a module script failed",
	"error loading dynamically imported module",
	"Unable to preload CSS",
	"Failed to load module script",
];

/** Whether an error is code of an older build: a server function or a file the server no longer has. */
export function isMissingCode(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	if (error.name === "ChunkLoadError") return true;
	return MISSING_CODE.some((text) => error.message.includes(text));
}

/** The build this page runs: its entry script changes name with every build. */
export function currentBuild(
	doc: Pick<Document, "querySelectorAll"> | undefined = globalThis.document,
): string {
	if (!doc) return "unknown";
	const scripts = [...doc.querySelectorAll<HTMLScriptElement>("script[type='module'][src]")];
	return scripts.map((script) => script.getAttribute("src") ?? "").join(" ") || "unknown";
}

/**
 * Loads the page new unless it did so already for this build. Returns whether it did.
 * Storage that cannot be used means no reload, so there is never a loop.
 */
export function reloadOncePerBuild(
	build = currentBuild(),
	storageOf: () => Pick<Storage, "getItem" | "setItem"> | undefined = () =>
		globalThis.sessionStorage,
	reload: () => void = () => globalThis.location.reload(),
): boolean {
	try {
		// Asking for the storage can throw by itself, as where the browser blocks it.
		const storage = storageOf();
		if (!storage || storage.getItem(KEY) === build) return false;
		storage.setItem(KEY, build);
	} catch {
		return false;
	}
	reload();
	return true;
}

/** Whether a field on the page holds text, which a reload would lose. */
export function holdsText(
	doc: Pick<Document, "querySelectorAll"> | undefined = globalThis.document,
): boolean {
	if (!doc) return false;
	const fields = doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
		"textarea, input:not([type='hidden'], [type='checkbox'], [type='radio'], [type='submit'], [type='button'])",
	);
	return [...fields].some((field) => !field.readOnly && !field.disabled && field.value !== "");
}

let listening = false;

/**
 * Vite tells the page when it could not preload code; the page then loads itself new, once per
 * build. Not while a field holds text: what was typed stays, and the error page offers the reload.
 */
export function reloadOnMissingCode(
	target: Pick<Window, "addEventListener"> | undefined = globalThis.window,
): void {
	if (!target || listening) return;
	listening = true;
	target.addEventListener("vite:preloadError", (event) => {
		if (!holdsText() && reloadOncePerBuild()) event.preventDefault();
	});
}
