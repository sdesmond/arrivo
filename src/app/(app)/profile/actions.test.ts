// @vitest-environment node
import { redirect } from "next/navigation";
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockUpdate, mockRequireUser, mockTransaction, mockRevalidatePath } = vi.hoisted(() => ({
  mockUpdate: vi.fn(),
  mockRequireUser: vi.fn().mockResolvedValue({ id: "user-1" }),
  mockTransaction: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireUser: mockRequireUser,
}));

vi.mock("@/db", () => ({
  db: {
    update: mockUpdate,
    transaction: mockTransaction,
    select: vi.fn(() => ({ from: () => ({ where: mockSelectWhere }) })),
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("@/db/schema", () => ({
  users: { tableName: "users" },
  credentialAuthorizations: {},
  trustedDevices: {},
  collaborators: { tableName: "collaborators" },
  trips: { tableName: "trips" },
  documents: { tableName: "documents" },
  invitations: { tableName: "invitations" },
}));

// Conditions come back as plain tuples so tests can assert which rows a statement targeted.
vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_column: unknown, value: unknown) => ["eq", value]),
  and: vi.fn((...conditions: unknown[]) => ["and", ...conditions]),
  inArray: vi.fn((_column: unknown, values: unknown) => ["inArray", values]),
  sql: vi.fn(),
}));

const { mockStorageDel, mockPublishTripEvent, mockPublishUserEvent, mockPurgeTripTopic, mockPublishInvitationChanged } =
  vi.hoisted(() => ({
    mockStorageDel: vi.fn(),
    mockPublishTripEvent: vi.fn(),
    mockPublishUserEvent: vi.fn(),
    mockPurgeTripTopic: vi.fn(),
    mockPublishInvitationChanged: vi.fn(),
  }));

vi.mock("@/lib/storage/storage-adapter", () => ({
  getStorageAdapter: () => ({ del: mockStorageDel }),
}));

vi.mock("@/lib/trip-events", () => ({
  publishTripEvent: mockPublishTripEvent,
  publishUserEvent: mockPublishUserEvent,
  purgeTripTopic: mockPurgeTripTopic,
}));

vi.mock("@/lib/invitations", () => ({
  publishInvitationChanged: mockPublishInvitationChanged,
}));

const {
  mockSignOut,
  mockSelectWhere,
  mockCheckThrottle,
  mockRecordFailure,
  mockClearFailures,
  mockBump,
  mockLockVersion,
} = vi.hoisted(() => ({
  mockSignOut: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockCheckThrottle: vi.fn(),
  mockRecordFailure: vi.fn(),
  mockClearFailures: vi.fn(),
  mockBump: vi.fn(),
  mockLockVersion: vi.fn(),
}));

vi.mock("@/auth", () => ({
  signOut: mockSignOut,
}));

vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn(), hash: vi.fn() },
}));

vi.mock("@/lib/auth-throttle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth-throttle")>()),
  checkThrottle: mockCheckThrottle,
  recordFailure: mockRecordFailure,
  clearFailures: mockClearFailures,
}));

vi.mock("@/lib/session-version", () => ({ bumpSessionVersion: mockBump, lockCurrentSecurityVersion: mockLockVersion }));

const { mockRecordActivity, mockAfter } = vi.hoisted(() => ({ mockRecordActivity: vi.fn(), mockAfter: vi.fn() }));
vi.mock("@/lib/activity", () => ({ recordActivity: mockRecordActivity }));
vi.mock("next/server", () => ({ after: mockAfter }));

// Runs a test against the real recorder with scheduling broken, proving a failed event cannot change the outcome.
async function breakRealRecorderScheduling() {
  const actual = await vi.importActual<typeof import("@/lib/activity")>("@/lib/activity");
  mockRecordActivity.mockImplementation(actual.recordActivity);
  mockAfter.mockImplementation(() => {
    throw new Error("outside request scope");
  });
  return vi.spyOn(console, "error").mockImplementation(() => undefined);
}

const { mockDeleteOwnAccount } = vi.hoisted(() => ({ mockDeleteOwnAccount: vi.fn() }));
vi.mock("@/lib/account-deletion", () => ({ deleteOwnAccount: mockDeleteOwnAccount }));

import bcrypt from "bcryptjs";
import { deleteAccount } from "./actions";
import { AccountDeletionFailure, LiveSyncEventType, TripDeletionAction } from "@/data/types";
import type { DeletedAccountSummary } from "@/data/types";
import { SIGN_IN_PASSWORD_MAX_LENGTH } from "@/lib/validation-limits";
const SUMMARY: DeletedAccountSummary = {
  rescindedInvitations: [{ inviteeId: "user-grace", tripId: "trip-shared" }],
  transferredTrips: [["trip-transferred", "user-ada"]],
  deletedTripIds: ["trip-solo"],
  deletedTripMembers: [{ tripId: "trip-solo", userId: "user-bo" }],
  remainingTripIds: ["trip-transferred", "trip-transferred"],
  storageUrls: ["/api/storage/docs/ticket.pdf", "/api/storage/covers/porto.jpg"],
  account: { id: "user-1", username: "alice" },
};

describe("deleteAccount — adapter around deleteOwnAccount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordActivity.mockReset();
    mockAfter.mockReset();
    mockRequireUser.mockResolvedValue({ id: "user-1", sessionVersion: 7 });
    mockStorageDel.mockResolvedValue(undefined);
    mockDeleteOwnAccount.mockResolvedValue({ ok: true, summary: SUMMARY });
    mockCheckThrottle.mockResolvedValue({ locked: false });
    mockSelectWhere.mockResolvedValue([{ passwordHash: "stored-hash" }]);
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
  });

  describe("re-authentication", () => {
    it("checks the typed password against the stored hash and clears the failure budget before deleting", async () => {
      await deleteAccount([], "correct-password");

      expect(bcrypt.compare).toHaveBeenCalledWith("correct-password", "stored-hash");
      expect(mockCheckThrottle.mock.calls[0][0]).toEqual([expect.objectContaining({ key: "delete:user-1" })]);
      expect(mockClearFailures).toHaveBeenCalledTimes(1);
      expect(mockClearFailures.mock.invocationCallOrder[0]).toBeLessThan(
        mockDeleteOwnAccount.mock.invocationCallOrder[0]
      );
    });

    it("counts the password length in characters, so a full-length emoji password is still checked", async () => {
      const emojiPassword = "😀".repeat(SIGN_IN_PASSWORD_MAX_LENGTH);

      await deleteAccount([], emojiPassword);

      expect(bcrypt.compare).toHaveBeenCalledWith(emojiPassword, "stored-hash");
      expect(mockDeleteOwnAccount).toHaveBeenCalled();
    });

    it("refuses a wrong password, counts the failure and deletes nothing", async () => {
      vi.mocked(bcrypt.compare).mockResolvedValue(false as never);

      await expect(deleteAccount([], "wrong")).resolves.toEqual({
        status: "error",
        message: "Current password is incorrect.",
        field: "password",
      });

      expect(mockRecordFailure).toHaveBeenCalledTimes(1);
      expect(mockRecordFailure.mock.calls[0][0]).toEqual([expect.objectContaining({ key: "delete:user-1" })]);
      expect(mockDeleteOwnAccount).not.toHaveBeenCalled();
      expectNoSideEffects();
    });

    it.each([
      ["missing", undefined],
      ["not a string", 12345],
      ["empty", ""],
      ["oversize", "p".repeat(SIGN_IN_PASSWORD_MAX_LENGTH + 1)],
      ["oversize in emoji", "😀".repeat(SIGN_IN_PASSWORD_MAX_LENGTH + 1)],
    ])("refuses a %s password without running bcrypt", async (_label, password) => {
      await expect(deleteAccount([], password as unknown as string)).resolves.toEqual({
        status: "error",
        message: "Current password is incorrect.",
        field: "password",
      });

      expect(bcrypt.compare).not.toHaveBeenCalled();
      expect(mockDeleteOwnAccount).not.toHaveBeenCalled();
      expectNoSideEffects();
    });

    it("refuses while locked out, before reading or comparing the password", async () => {
      mockCheckThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 600 });

      await expect(deleteAccount([], "correct-password")).resolves.toEqual({
        status: "error",
        message: "Too many attempts. Try again in 10 minutes.",
        field: "password",
      });

      expect(mockSelectWhere).not.toHaveBeenCalled();
      expect(bcrypt.compare).not.toHaveBeenCalled();
      expect(mockDeleteOwnAccount).not.toHaveBeenCalled();
    });

    it("refuses an account that has no password to confirm with", async () => {
      mockSelectWhere.mockResolvedValue([{ passwordHash: null }]);

      await expect(deleteAccount([], "anything")).resolves.toEqual({
        status: "error",
        message: "Current password is incorrect.",
        field: "password",
      });

      expect(bcrypt.compare).not.toHaveBeenCalled();
      expect(mockDeleteOwnAccount).not.toHaveBeenCalled();
    });

    it("does not spend the failure budget on a malformed choices payload", async () => {
      await deleteAccount("everything" as unknown as Parameters<typeof deleteAccount>[0], "wrong");

      expect(mockCheckThrottle).not.toHaveBeenCalled();
      expect(mockRecordFailure).not.toHaveBeenCalled();
    });
  });

  it("deletes for the signed-in user with the given choices", async () => {
    const choices = [{ tripId: "trip-transferred", action: TripDeletionAction.Delete }] as const;

    await expect(deleteAccount([...choices], "correct-password")).resolves.toEqual({ status: "success" });

    expect(mockDeleteOwnAccount).toHaveBeenCalledWith(expect.anything(), "user-1", choices, 7);
  });

  it("publishes events, cleans up files and signs out only after the deletion commits", async () => {
    await deleteAccount([], "correct-password");

    expect(mockPublishInvitationChanged).toHaveBeenCalledWith("user-grace", "trip-shared");
    expect(mockPublishTripEvent).toHaveBeenCalledWith("trip-solo", {
      type: LiveSyncEventType.TripDeleted,
      tripId: "trip-solo",
    });
    expect(mockPublishUserEvent).toHaveBeenCalledWith("user-bo", {
      type: LiveSyncEventType.TripDeleted,
      tripId: "trip-solo",
    });
    expect(mockPurgeTripTopic).toHaveBeenCalledWith("trip-solo");
    // Duplicate memberships on one trip produce a single notification.
    expect(mockPublishTripEvent).toHaveBeenCalledWith("trip-transferred", {
      type: LiveSyncEventType.MembershipChanged,
      tripId: "trip-transferred",
    });
    expect(
      mockPublishTripEvent.mock.calls.filter(([, event]) => event.type === LiveSyncEventType.MembershipChanged)
    ).toHaveLength(1);
    expect(mockPublishUserEvent).toHaveBeenCalledWith("user-ada", {
      type: LiveSyncEventType.MembershipChanged,
      tripId: "trip-transferred",
    });
    expect(mockStorageDel).toHaveBeenCalledTimes(2);
    expect(mockStorageDel).toHaveBeenCalledWith("/api/storage/docs/ticket.pdf");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/trips");
    expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/sign-in" });
    expect(mockSignOut.mock.invocationCallOrder[0]).toBeGreaterThan(mockDeleteOwnAccount.mock.invocationCallOrder[0]);
  });

  it("records one account_deleted event with the captured identity, before cleanup and sign-out", async () => {
    await deleteAccount([], "correct-password");
    expect(mockRecordActivity).toHaveBeenCalledTimes(1);
    expect(mockRecordActivity).toHaveBeenCalledWith({
      type: "account_deleted",
      actor: { id: "user-1", username: "alice" },
    });
    const [recorded] = mockRecordActivity.mock.invocationCallOrder;
    expect(mockDeleteOwnAccount.mock.invocationCallOrder[0]).toBeLessThan(recorded);
    expect(recorded).toBeLessThan(mockStorageDel.mock.invocationCallOrder[0]);
    expect(recorded).toBeLessThan(mockSignOut.mock.invocationCallOrder[0]);
    // No implicit logout event for the deletion's sign-out.
    expect(mockRecordActivity.mock.calls.map(([event]) => event.type)).toEqual(["account_deleted"]);
  });

  it("keeps the outcome when the real recorder cannot schedule its write", async () => {
    const log = await breakRealRecorderScheduling();
    await expect(deleteAccount([], "correct-password")).resolves.toEqual({ status: "success" });
    expect(mockStorageDel).toHaveBeenCalledTimes(2);
    expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/sign-in" });
    log.mockRestore();
  });

  it("does not fail the deletion when a file cleanup rejects", async () => {
    mockStorageDel.mockRejectedValue(new Error("disk gone"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(deleteAccount([], "correct-password")).resolves.toEqual({ status: "success" });

    expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/sign-in" });
    warn.mockRestore();
  });

  it("keeps the committed deletion and signs out when a notification throws", async () => {
    mockPublishTripEvent.mockImplementation(() => {
      throw new Error("bus down");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(deleteAccount([], "correct-password")).resolves.toEqual({ status: "success" });

    expect(mockStorageDel).toHaveBeenCalledTimes(2);
    expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/sign-in" });
    warn.mockRestore();
    mockPublishTripEvent.mockReset();
  });

  it("redirects revoked authentication before success effects", async () => {
    mockDeleteOwnAccount.mockResolvedValue({ ok: false, reason: AccountDeletionFailure.Unauthorized });
    vi.mocked(redirect).mockImplementationOnce(() => {
      throw new Error("NEXT_REDIRECT");
    });
    await expect(deleteAccount([], "correct-password")).rejects.toThrow("NEXT_REDIRECT");
    expectNoSideEffects();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
  it("returns stale without side effects when the choices changed", async () => {
    mockDeleteOwnAccount.mockResolvedValue({ ok: false, reason: AccountDeletionFailure.Stale });

    await expect(deleteAccount([], "correct-password")).resolves.toEqual({
      status: "error",
      message: "Your shared trips changed. Review them and try again.",
      stale: true,
    });

    expectNoSideEffects();
  });

  it("explains the refusal, without stale, when the user is the last completed admin", async () => {
    mockDeleteOwnAccount.mockResolvedValue({ ok: false, reason: AccountDeletionFailure.LastAdmin });

    await expect(deleteAccount([], "correct-password")).resolves.toEqual({
      status: "error",
      message: "You're the only admin with a finished account. Make another account an admin before deleting yours.",
    });

    expectNoSideEffects();
  });

  it("returns stale for a malformed choices payload without deleting", async () => {
    await expect(
      deleteAccount("everything" as unknown as Parameters<typeof deleteAccount>[0], "correct-password")
    ).resolves.toEqual(expect.objectContaining({ stale: true }));
    expect(mockDeleteOwnAccount).not.toHaveBeenCalled();
  });

  it("skips cleanup, notifications and sign-out when the deletion fails", async () => {
    mockDeleteOwnAccount.mockRejectedValue(new Error("db down"));

    await expect(deleteAccount([], "correct-password")).rejects.toThrow("db down");

    expectNoSideEffects();
  });
});

function expectNoSideEffects() {
  expect(mockStorageDel).not.toHaveBeenCalled();
  expect(mockPublishTripEvent).not.toHaveBeenCalled();
  expect(mockPublishUserEvent).not.toHaveBeenCalled();
  expect(mockPublishInvitationChanged).not.toHaveBeenCalled();
  expect(mockSignOut).not.toHaveBeenCalled();
  expect(mockRecordActivity).not.toHaveBeenCalled();
}
