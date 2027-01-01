import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mayMakeAccount } from "../auth/deployment";
import { createDb } from ".";
import { migratedD1 } from "./faulty-d1";

// A workspace's invitation lets its address make an account while sign-up is closed, and only while
// whoever sent it may still invite there. Asked of the rule in words and of the trigger that holds it.

let d1: D1Database;
let dispose: () => Promise<void>;

const run = (query: string, ...values: unknown[]) =>
	d1
		.prepare(query)
		.bind(...values)
		.run();

const addUser = (id: string, email: string) =>
	run("INSERT INTO user (id, name, email) VALUES (?, ?, ?)", id, id, email);

const addMember = (id: string, role: string) =>
	run(
		"INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?, 'w', ?, ?, 0)",
		`member-${id}`,
		id,
		role,
	);

const INVITED = "invited@example.com";

beforeAll(async () => {
	({ d1, dispose } = await migratedD1("sign-up-way-in-test"));
	// The first account needs no way in.
	await addUser("owner", "owner@example.com");
	await run("UPDATE deployment SET sign_up = 'closed', owner_id = 'owner' WHERE id = 1");
	await run(
		"INSERT INTO sign_up_allow (entry, added_at, added_by) VALUES ('sender@example.com', 0, 'owner')",
	);
	await addUser("sender", "sender@example.com");
	await run("INSERT INTO organization (id, name, slug, created_at) VALUES ('w', 'W', 'w', 0)");
	await addMember("owner", "owner");
	await addMember("sender", "admin");
	await run(
		`INSERT INTO invitation (id, organization_id, email, role, status, expires_at, inviter_id, created_at)
		VALUES ('i', 'w', ?, 'member', 'pending', ?, 'sender', 0)`,
		INVITED,
		Date.now() + 60_000,
	);
});

afterAll(async () => {
	await dispose?.();
});

describe("an invitation whose sender", () => {
	it.each([
		["was made a member", "UPDATE member SET role = 'member' WHERE user_id = 'sender'"],
		["was removed", "DELETE FROM member WHERE user_id = 'sender'"],
	])("%s is no way in", async (_, change) => {
		await run(change);

		expect(await mayMakeAccount(createDb(d1), INVITED)).toBe(false);
		await expect(addUser("invited", INVITED)).rejects.toThrow("sign-up is closed here");
	});

	it("may still invite is one", async () => {
		await addMember("sender", "admin");

		expect(await mayMakeAccount(createDb(d1), INVITED)).toBe(true);
		await addUser("invited", INVITED);
	});
});
