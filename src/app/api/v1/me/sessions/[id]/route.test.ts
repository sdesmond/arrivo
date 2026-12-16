import { expect, it, vi } from "vitest";
const { remove, apiRoute } = vi.hoisted(() => ({
  remove: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ removeSession: remove }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { DELETE } from "./route";
import { removeSession } from "@/lib/api/contract/account-security";

it("registers DELETE without idempotency and removes the session for the actor", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === removeSession)?.[2]).toEqual({
    response: expect.objectContaining({ name: "SessionEnded" }),
  });
  const actor = { userId: "user", sessionVersion: 3 };
  remove.mockResolvedValue(null);
  await expect(
    (DELETE as unknown as (input: unknown) => Promise<unknown>)({ actor, params: { id: "session-1" }, body: {} })
  ).resolves.toBeNull();
  expect(remove).toHaveBeenCalledWith(actor, "session-1");
});
