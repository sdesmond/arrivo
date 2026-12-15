import { expect, it, vi } from "vitest";
const { service, apiRoute } = vi.hoisted(() => ({
  service: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/account-security", () => ({ regenerateRecoveryCodes: service }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { POST } from "./route";
import { regenerateRecoveryCodes } from "@/lib/api/contract/account-security";

it("registers POST for completed sessions only, without idempotency, and passes the body through", async () => {
  const call = apiRoute.mock.calls.find((entry) => entry[0] === regenerateRecoveryCodes);
  expect(call).toBeDefined();
  expect(call?.[2]).toEqual({ response: expect.objectContaining({ name: "RecoveryCodesIssued" }) });
  const actor = { userId: "user", sessionVersion: 3 };
  const body = { password: "pw", code: "123456" };
  service.mockResolvedValue("answer");
  await expect((POST as unknown as (input: unknown) => Promise<unknown>)({ actor, params: {}, body })).resolves.toBe(
    "answer"
  );
  expect(service).toHaveBeenCalledWith(actor, body);
});
