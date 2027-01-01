import { describe, expect, it, vi } from "vitest";
import { holdsText, isMissingCode, reloadOncePerBuild } from "./new-build";

function memory() {
	const values = new Map<string, string>();
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
	};
}

describe("a page opened before a release", () => {
	it("knows code of an older build: a server function the server no longer has, or a missing file", () => {
		expect(isMissingCode(new Error("Server function info not found for abc123"))).toBe(true);
		expect(isMissingCode(new TypeError("Importing a module script failed."))).toBe(true);
		expect(
			isMissingCode(
				new TypeError("Failed to fetch dynamically imported module: https://x/assets/a.js"),
			),
		).toBe(true);
		expect(isMissingCode(new Error("Scan not found"))).toBe(false);
	});

	it("loads itself new once per build, never in a loop", () => {
		const storage = memory();
		const reload = vi.fn();
		expect(reloadOncePerBuild("/assets/main-A.js", () => storage, reload)).toBe(true);
		expect(reloadOncePerBuild("/assets/main-A.js", () => storage, reload)).toBe(false);
		expect(reloadOncePerBuild("/assets/main-B.js", () => storage, reload)).toBe(true);
		expect(reload).toHaveBeenCalledTimes(2);
	});

	it("does not reload, and does not throw, where the browser blocks storage", () => {
		const reload = vi.fn();
		const blocked = () => {
			throw new Error("The operation is insecure.");
		};
		expect(reloadOncePerBuild("/assets/main-A.js", blocked, reload)).toBe(false);
		expect(
			reloadOncePerBuild(
				"/assets/main-A.js",
				() => ({ getItem: blocked, setItem: blocked }),
				reload,
			),
		).toBe(false);
		expect(reload).not.toHaveBeenCalled();
	});

	it("knows a field with typed text, which a reload would lose", () => {
		const page = (...fields: object[]) => ({ querySelectorAll: () => fields }) as never;
		const field = { value: "", readOnly: false, disabled: false };
		expect(holdsText(page(field))).toBe(false);
		expect(holdsText(page(field, { ...field, value: "half a sentence" }))).toBe(true);
		expect(holdsText(page({ ...field, value: "shown only", readOnly: true }))).toBe(false);
	});
});
