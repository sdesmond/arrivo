import { expect, it, vi } from "vitest";
const { change, apiRoute } = vi.hoisted(() => ({
  change: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ changePassword: change }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { PUT } from "./route";
import { changePassword } from "@/lib/api/contract/account-security";

it("registers PUT without idempotency and changes the actor's password from the body", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === changePassword)?.[2]).toEqual({
    response: expect.objectContaining({ name: "SessionEnded" }),
  });
  const actor = { userId: "user", sessionVersion: 3 };
  const body = { currentPassword: "old-password", newPassword: "new-password" };
  await (PUT as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body });
  expect(change).toHaveBeenCalledWith(actor, body);
});
