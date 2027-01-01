import { describe, expect, it, vi } from "vitest";
import { deliverMissedLogouts } from "./logouts";

const read = vi.hoisted(() => vi.fn());

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("./auth", () => ({
	db: { select: () => ({ from: () => ({ where: () => ({ get: read }) }) }) },
	getAuth: vi.fn(),
}));

describe("a short fault under the logout consumer", () => {
	it("costs the message it hit one paused try, and the rest of the batch nothing", async () => {
		read.mockRejectedValueOnce(new Error("D1 is away")).mockResolvedValue(undefined);
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const [hit, next] = ["one", "two"].map((id) => ({
			id,
			attempts: 1,
			body: { clientId: "track", sub: "pairwise-person", sid: id },
			ack: vi.fn(),
			retry: vi.fn(),
		}));
		await deliverMissedLogouts({
			queue: "logouts",
			messages: [hit, next],
		} as unknown as MessageBatch<unknown>);
		expect(hit?.retry).toHaveBeenCalledWith({ delaySeconds: 120 });
		expect(next?.ack).toHaveBeenCalled();
	});
});
