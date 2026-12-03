import { expect, it, vi } from "vitest";
const { start, apiRoute } = vi.hoisted(() => ({
  start: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ startMfaEnrollment: start }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { POST } from "./route";
import { startMfaEnrollment } from "@/lib/api/contract/account-security";

it("registers POST for enrollment-only sessions, without idempotency, and starts for the actor", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === startMfaEnrollment)?.[2]).toEqual({ allowEnrollment: true });
  const actor = { userId: "user", sessionVersion: 3 };
  await (POST as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body: {} });
  expect(start).toHaveBeenCalledWith(actor);
});
