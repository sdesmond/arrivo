import { expect, it, vi } from "vitest";
const { create, apiRoute } = vi.hoisted(() => ({
  create: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/profile-lists", () => ({ addWishlistDestination: create }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { POST } from "./route";
import { wishlistDestinationResponse } from "@/lib/api/response/profile";
import { addWishlistDestination } from "@/lib/api/contract/profile";

it("registers the idempotent POST and forwards the replay", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === addWishlistDestination)?.[2]).toEqual({
    idempotent: {},
    response: wishlistDestinationResponse,
  });
  const actor = { userId: "user" };
  const replay = { key: "retry", method: "POST", path: "/api/v1/me/wishlist" };
  const body = { id: "id" };
  await (POST as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body, replay });
  expect(create).toHaveBeenCalledWith(actor, body, replay);
});
