import { expect, it, vi } from "vitest";
const { read, update, apiRoute } = vi.hoisted(() => ({
  read: vi.fn(),
  update: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/profile", () => ({ getProfile: read, updateProfile: update }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { GET, PATCH } from "./route";
import { updatedProfileResponse, userProfileResponse } from "@/lib/api/response/profile";
import { getProfile, updateProfile } from "@/lib/api/contract/profile";

it("registers the idempotent PATCH and forwards the replay", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === updateProfile)?.[2]).toEqual({
    idempotent: {},
    response: updatedProfileResponse,
  });
  const actor = { userId: "user" };
  const replay = { key: "retry", method: "PATCH", path: "/api/v1/me" };
  const body = { name: "Ada" };
  await (PATCH as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body, replay });
  expect(update).toHaveBeenCalledWith(actor, body, replay);
});

it("registers GET without idempotency", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === getProfile)?.[2]).toEqual({ response: userProfileResponse });
  const actor = { userId: "user" };
  await (GET as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body: {} });
  expect(read).toHaveBeenCalledWith(actor, {});
});
