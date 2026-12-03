import { expect, it, vi } from "vitest";
const { signOut, apiRoute } = vi.hoisted(() => ({
  signOut: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ signOutEverywhere: signOut }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { DELETE } from "./route";
import { signOutEverywhere } from "@/lib/api/contract/account-security";

it("registers DELETE without idempotency and signs the actor out everywhere", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === signOutEverywhere)?.[2]).toBeUndefined();
  const actor = { userId: "user", sessionVersion: 3 };
  await (DELETE as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body: {} });
  expect(signOut).toHaveBeenCalledWith(actor);
});
