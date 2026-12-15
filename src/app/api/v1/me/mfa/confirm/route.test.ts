import { expect, it, vi } from "vitest";
const { confirm, apiRoute } = vi.hoisted(() => ({
  confirm: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ confirmMfaEnrollment: confirm }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { POST } from "./route";
import { confirmMfaEnrollment } from "@/lib/api/contract/account-security";

it("registers POST for enrollment-only sessions, without idempotency, and confirms the body's code", async () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === confirmMfaEnrollment)?.[2]).toEqual({
    allowEnrollment: true,
    response: expect.objectContaining({ name: "MfaEnrollmentConfirmed" }),
  });
  const actor = { userId: "user", sessionVersion: 3 };
  await (POST as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body: { code: "123456" } });
  expect(confirm).toHaveBeenCalledWith(actor, "123456");
});
