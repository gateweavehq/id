import { afterEach, describe, expect, it, vi } from "vitest";
import { limitRecipients, networkOf } from "./index";

// No Durable Object here, so the limits count in this process.
vi.mock("cloudflare:workers", () => ({ env: {}, DurableObject: class {} }));

afterEach(() => {
	vi.restoreAllMocks();
});

const email = (to: string) => ({ to, subject: "s", text: "t", html: "h" });

function mail(refusal?: Error) {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const sent: [string, boolean][] = [];
	const passed: object[] = [];
	const mailer = limitRecipients(
		{
			send: async (message) => {
				passed.push(message);
				if (refusal) throw refusal;
			},
		},
		async (job, accepted) => void sent.push([job, accepted]),
	);
	return { mailer, sent, passed, warn };
}

describe("what becomes of an email", () => {
	it("is heard of for a notice too", async () => {
		const { mailer, sent } = mail();
		await mailer?.send({ ...email("a@example.com"), notice: true });
		expect(sent).toEqual([["code-mail", true]]);
	});

	it("is logged by its code and the invitation, never the address or the words", async () => {
		const { mailer, warn, passed } = mail(
			Object.assign(new Error("b@example.com is full"), { code: "E_RATE_LIMIT_EXCEEDED" }),
		);
		await expect(
			mailer?.send({ ...email("b@example.com"), invitation: true, ref: "invite-7" }),
		).rejects.toThrow();
		expect(warn.mock.calls).toEqual([
			["email: invitation-mail not sent: E_RATE_LIMIT_EXCEEDED, invitation invite-7"],
		]);
		expect(passed[0]).not.toHaveProperty("ref");
	});
});

describe("the network a report comes from", () => {
	it("is an IPv4 address, or an IPv6 address's /64", () => {
		expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
		expect(networkOf("2001:db8:0:12::1")).toBe(networkOf("2001:0db8:0000:0012:ffff::2"));
		expect(networkOf("2001:db8::1")).not.toBe(networkOf("2001:db8:0:1::1"));
	});
});
