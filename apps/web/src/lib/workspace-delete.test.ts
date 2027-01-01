import { describe, expect, it } from "vitest";
import { inEnglish } from "./phrase";
import type { WorkspaceDetails } from "./workspace";
import { deleteTakes } from "./workspace-delete";

const some = <T>(count: number) => Array.from({ length: count }, () => ({}) as T);
const details = (apps: number, groups: number) => ({
	apps: some<WorkspaceDetails["apps"][number]>(apps),
	groups: some<WorkspaceDetails["groups"][number]>(groups),
});

describe("what deleting a workspace takes with it", () => {
	it("names its apps and groups with their number", () => {
		expect(deleteTakes(details(2, 3), inEnglish)).toBe(
			"It takes 2 apps and 3 groups with it: nobody can sign in to its apps again, and their secrets and machine clients stop working.",
		);
		expect(deleteTakes(details(1, 0), inEnglish)).toBe(
			"It takes 1 app with it: nobody can sign in to its apps again, and their secrets and machine clients stop working.",
		);
		expect(deleteTakes(details(0, 1), inEnglish)).toBe("It takes 1 group with it.");
	});

	it("adds nothing when it has neither", () => {
		expect(deleteTakes(details(0, 0), inEnglish)).toBe("");
	});
});
