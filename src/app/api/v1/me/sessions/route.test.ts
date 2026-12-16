import { expect, it, vi } from "vitest";
const { signOut, list, apiRoute } = vi.hoisted(() => ({
  signOut: vi.fn(),
  list: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ signOutEverywhere: signOut, listSessions: list }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { DELETE, GET } from "./route";
import { listSessions, signOutEverywhere } from "@/lib/api/contract/account-security";

it("registers DELETE without idempotency and signs the actor out everywhere", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === signOutEverywhere)?.[2]).toEqual({
    response: expect.objectContaining({ name: "SessionEnded" }),
  });
  const actor = { userId: "user", sessionVersion: 3 };
  await (DELETE as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body: {} });
  expect(signOut).toHaveBeenCalledWith(actor);
});

it("registers GET and lists the actor's sessions", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === listSessions)?.[2]).toEqual({
    response: expect.objectContaining({ name: "SessionList" }),
  });
  const actor = { userId: "user", sessionVersion: 3 };
  list.mockResolvedValue([]);
  await expect(
    (GET as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body: {} })
  ).resolves.toEqual([]);
  expect(list).toHaveBeenCalledWith(actor);
});
