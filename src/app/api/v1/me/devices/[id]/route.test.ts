import { expect, it, vi } from "vitest";
const { remove, apiRoute } = vi.hoisted(() => ({
  remove: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ removeTrustedDevice: remove }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { DELETE } from "./route";
import { removeTrustedDevice } from "@/lib/api/contract/account-security";

it("registers DELETE without idempotency and removes the device for the actor", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === removeTrustedDevice)?.[2]).toBeUndefined();
  const actor = { userId: "user", sessionVersion: 3 };
  remove.mockResolvedValue(null);
  await expect(
    (DELETE as unknown as (input: unknown) => Promise<unknown>)({ actor, params: { id: "device-1" }, body: {} })
  ).resolves.toBeNull();
  expect(remove).toHaveBeenCalledWith(actor, "device-1");
});
