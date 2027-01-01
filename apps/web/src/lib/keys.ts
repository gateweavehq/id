/** Keys that step a closed select from one choice to the next, as Windows browsers have it. */
export const STEPPING_KEYS: ReadonlySet<string> = new Set([
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight",
	"Home",
	"End",
	"PageUp",
	"PageDown",
]);

/** The key that takes what a select was stepped to. */
export const ENTER_KEY = "Enter";
