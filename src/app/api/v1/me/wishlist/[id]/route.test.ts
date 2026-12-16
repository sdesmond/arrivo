import { expect, it, vi } from "vitest";
const { remove, apiRoute } = vi.hoisted(() => ({
  remove: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/profile-lists", () => ({ deleteWishlistDestination: remove }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { DELETE } from "./route";
import { deleteWishlistDestination } from "@/lib/api/contract/profile";

it("registers the idempotent DELETE and forwards the id and replay", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === deleteWishlistDestination)?.[2]).toEqual({ idempotent: {} });
  const actor = { userId: "user" };
  const replay = { key: "retry", method: "DELETE", path: "/api/v1/me/x/row" };
  await (DELETE as unknown as (input: unknown) => Promise<unknown>)({ actor, params: { id: "row" }, body: {}, replay });
  expect(remove).toHaveBeenCalledWith(actor, "row", {}, replay);
});
