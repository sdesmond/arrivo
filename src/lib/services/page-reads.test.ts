// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invitations: vi.fn(), mfa: vi.fn(), expenses: vi.fn() }));
vi.mock("@/lib/invitations", () => ({ getMyPendingInvitations: mocks.invitations }));
vi.mock("@/lib/mfa-store", () => ({ getMfaStatus: mocks.mfa }));
vi.mock("@/lib/queries", () => ({ listExpensesForUserInRange: mocks.expenses }));

import { readExpensesInRange, readMfaStatus, readMyInvitations } from "./page-reads";

beforeEach(() => vi.resetAllMocks());

it("wraps the caller's pending invitations, and only asks for the caller's", async () => {
  const invitation = { id: "invitation", tripName: "Rome" };
  mocks.invitations.mockResolvedValue([invitation]);
  await expect(readMyInvitations("caller")).resolves.toEqual({ invitations: [invitation] });
  expect(mocks.invitations).toHaveBeenCalledExactlyOnceWith("caller");
});

it("returns an empty list when nothing is pending", async () => {
  mocks.invitations.mockResolvedValue([]);
  await expect(readMyInvitations("caller")).resolves.toEqual({ invitations: [] });
});

it.each([
  { enabled: false, recoveryCodesRemaining: 0 },
  { enabled: true, enabledAt: "2026-01-02T03:04:05.000Z", recoveryCodesRemaining: 7 },
])("returns the MFA status %j unchanged", async (status) => {
  mocks.mfa.mockResolvedValue(status);
  await expect(readMfaStatus("caller")).resolves.toBe(status);
  expect(mocks.mfa).toHaveBeenCalledExactlyOnceWith("caller");
});

it("passes the caller and range to the page query and returns its result unchanged", async () => {
  const result = { trips: [{ id: "trip" }], expenses: [{ id: "expense" }] };
  mocks.expenses.mockResolvedValue(result);
  await expect(readExpensesInRange("caller", "2026-01-01", "2026-12-31")).resolves.toBe(result);
  expect(mocks.expenses).toHaveBeenCalledExactlyOnceWith("caller", "2026-01-01", "2026-12-31");
});

it("lets a read failure propagate", async () => {
  mocks.mfa.mockRejectedValue(new Error("database unavailable"));
  await expect(readMfaStatus("caller")).rejects.toThrow("database unavailable");
});
