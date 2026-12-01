// @vitest-environment node
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { decryptField, isEncryptedField } from "@/lib/field-encryption";

const TEST_KEY = randomBytes(32).toString("base64");
vi.stubEnv("DATA_ENCRYPTION_KEY", TEST_KEY);

const { mockReturning, mockWhere, mockSet, mockUpdate, mockRequireUser, mockTransaction, mockRevalidatePath } =
  vi.hoisted(() => {
    const mockReturning = vi.fn().mockResolvedValue([{ id: "companion-1" }]);
    const mockWhere = vi.fn().mockResolvedValue(undefined);
    const mockSet = vi.fn().mockReturnValue({ where: mockWhere });
    const mockUpdate = vi.fn().mockReturnValue({ set: mockSet });
    const mockRequireUser = vi.fn().mockResolvedValue({ id: "user-1" });
    const mockTransaction = vi.fn();
    const mockRevalidatePath = vi.fn();
    return { mockReturning, mockWhere, mockSet, mockUpdate, mockRequireUser, mockTransaction, mockRevalidatePath };
  });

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

const { mockReadPolicy } = vi.hoisted(() => ({ mockReadPolicy: vi.fn() }));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: mockReadPolicy }));

vi.mock("@/db/schema", () => ({
  users: { tableName: "users" },
  credentialAuthorizations: {},
  trustedDevices: {},
  collaborators: { tableName: "collaborators" },
  trips: { tableName: "trips" },
  documents: { tableName: "documents" },
  invitations: { tableName: "invitations" },
  userLoyaltyNumbers: {},
  userWishlistDestinations: {},
  userCompanions: {},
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
  mockSecurityExecute,
} = vi.hoisted(() => ({
  mockSignOut: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockCheckThrottle: vi.fn(),
  mockRecordFailure: vi.fn(),
  mockClearFailures: vi.fn(),
  mockBump: vi.fn(),
  mockLockVersion: vi.fn(),
  mockSecurityExecute: vi.fn(),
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
import { changePassword, deleteAccount } from "./actions";
import { AccountDeletionFailure, DEFAULT_PASSWORD_POLICY, LiveSyncEventType, TripDeletionAction } from "@/data/types";
import type { DeletedAccountSummary } from "@/data/types";
import { SIGN_IN_PASSWORD_MAX_LENGTH } from "@/lib/validation-limits";
import { addCompanion, addLoyaltyNumber, addWishlistDestination, updateCompanion } from "./actions";

interface RecordedInsert {
  table: unknown;
  values: unknown;
}

function createTransactionMock(selectResults: unknown[][]) {
  const recordedInserts: RecordedInsert[] = [];
  let selectIndex = 0;

  const transaction = {
    execute: vi.fn().mockResolvedValue([{ id: "user-1" }]),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn(async (values: unknown) => {
        recordedInserts.push({ table, values });
      }),
    })),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => selectResults[selectIndex++] ?? []),
      })),
    })),
  };

  return { recordedInserts, transaction };
}

describe("travel documents without DATA_ENCRYPTION_KEY", () => {
  const NEEDS_KEY = "Saving travel documents needs DATA_ENCRYPTION_KEY set on the server.";

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DATA_ENCRYPTION_KEY", "");
    mockUpdate.mockReturnValue({ set: mockSet });
    mockSet.mockReturnValue({ where: mockWhere });
    mockWhere.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: "companion-1" }]);
    mockRequireUser.mockResolvedValue({ id: "user-1" });
  });

  afterEach(() => vi.stubEnv("DATA_ENCRYPTION_KEY", TEST_KEY));

  it("refuses to save a companion's known traveler number instead of failing", async () => {
    await expect(updateCompanion("companion-1", { name: "Al", knownTravelerNumber: "K1" })).resolves.toEqual({
      error: NEEDS_KEY,
    });
  });

  it("still saves a companion when the travel documents are cleared", async () => {
    await expect(updateCompanion("companion-1", { name: "Al" })).resolves.toEqual({});
  });
});

describe("updateCompanion — passportExpiry validation, zero-row detection, exception safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ set: mockSet });
    mockSet.mockReturnValue({ where: mockWhere });
    mockWhere.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: "companion-1" }]);
    mockRequireUser.mockResolvedValue({ id: "user-1" });
  });

  it("returns {} on successful update", async () => {
    const result = await updateCompanion("companion-1", { name: "Alice" });
    expect(result).toEqual({});
  });

  it("returns {} when passportExpiry is a valid YYYY-MM-DD date", async () => {
    const result = await updateCompanion("companion-1", { passportExpiry: "2030-01-01" });
    expect(result).toEqual({});
  });

  it("returns error when passportExpiry is not in YYYY-MM-DD format", async () => {
    const result = await updateCompanion("companion-1", { passportExpiry: "01/01/2030" });
    expect(result).toEqual({ error: "Passport expiry must be a valid date (YYYY-MM-DD)." });
  });

  it("returns error when passportExpiry is an impossible calendar date", async () => {
    const result = await updateCompanion("companion-1", { passportExpiry: "2027-02-30" });
    expect(result).toEqual({ error: "Passport expiry must be a valid date (YYYY-MM-DD)." });
  });

  it("returns error when passportExpiry is a free-form string", async () => {
    const result = await updateCompanion("companion-1", { passportExpiry: "next year" });
    expect(result).toEqual({ error: "Passport expiry must be a valid date (YYYY-MM-DD)." });
  });

  it("encrypts companion passport and known traveler numbers before writing", async () => {
    await updateCompanion("companion-1", { name: "Alice", passportNumber: "P1", knownTravelerNumber: "K1" });
    const written = mockSet.mock.calls[0][0];
    expect(decryptField(written.passportNumber)).toBe("P1");
    expect(isEncryptedField(written.passportNumber)).toBe(true);
    expect(decryptField(written.knownTravelerNumber)).toBe("K1");
    expect(isEncryptedField(written.knownTravelerNumber)).toBe(true);
  });

  it("returns not-found error when update affects zero rows", async () => {
    mockReturning.mockResolvedValue([]);
    const result = await updateCompanion("unknown-id", { name: "Alice" });
    expect(result).toEqual({ error: "Companion not found." });
  });

  it("returns error when db.update throws", async () => {
    mockReturning.mockRejectedValue(new Error("constraint violation"));
    const result = await updateCompanion("companion-1", { name: "Alice" });
    expect(result).toEqual({ error: "Something went wrong." });
  });

  it("returns error when companion name is empty", async () => {
    const result = await updateCompanion("companion-1", { name: "" });
    expect(result).toEqual({ error: "Companion name is required." });
  });

  it("returns error when companion name exceeds 50 chars", async () => {
    const result = await updateCompanion("companion-1", { name: "x".repeat(51) });
    expect(result).toEqual({ error: "Companion name must be 50 characters or fewer." });
  });
});

describe("profile action transactions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireUser.mockResolvedValue({ id: "user-1" });
  });

  it("adds loyalty numbers inside a transaction and revalidates the profile route", async () => {
    const { recordedInserts, transaction } = createTransactionMock([[{ nextPos: 4 }]]);
    mockTransaction.mockImplementation(async (callback: (tx: typeof transaction) => Promise<void>) =>
      callback(transaction)
    );

    await addLoyaltyNumber({ programName: "SkyMiles", memberNumber: "12345" });

    expect(transaction.execute).toHaveBeenCalledOnce();
    expect(recordedInserts).toEqual([
      {
        table: expect.anything(),
        values: { userId: "user-1", programName: "SkyMiles", memberNumber: "12345", position: 4 },
      },
    ]);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/profile");
  });

  it("adds wishlist destinations inside a transaction and revalidates the profile route", async () => {
    const { recordedInserts, transaction } = createTransactionMock([[{ nextPos: 2 }]]);
    mockTransaction.mockImplementation(async (callback: (tx: typeof transaction) => Promise<void>) =>
      callback(transaction)
    );

    await addWishlistDestination({ name: "Kyoto" });

    expect(transaction.execute).toHaveBeenCalledOnce();
    expect(recordedInserts).toEqual([
      {
        table: expect.anything(),
        values: { userId: "user-1", name: "Kyoto", position: 2 },
      },
    ]);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/profile");
  });

  it("adds companions inside a transaction and returns success", async () => {
    const { recordedInserts, transaction } = createTransactionMock([[{ count: 3 }], [{ nextPos: 7 }]]);
    mockTransaction.mockImplementation(async (callback: (tx: typeof transaction) => Promise<void>) =>
      callback(transaction)
    );

    const result = await addCompanion({ name: "Alice", age: 29 });

    expect(result).toEqual({});
    expect(transaction.execute).toHaveBeenCalledOnce();
    expect(recordedInserts).toEqual([
      {
        table: expect.anything(),
        values: { userId: "user-1", name: "Alice", age: 29, position: 7 },
      },
    ]);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/profile");
  });

  it("returns the companion cap error when the transaction detects 20 existing rows", async () => {
    const { transaction } = createTransactionMock([[{ count: 20 }]]);
    mockTransaction.mockImplementation(async (callback: (tx: typeof transaction) => Promise<void>) =>
      callback(transaction)
    );

    const result = await addCompanion({ name: "Alice" });

    expect(result).toEqual({ error: "Companion limit reached (20 maximum)." });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});

describe("changePassword — throttling and session revocation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordActivity.mockReset();
    mockAfter.mockReset();
    mockBump.mockReset();
    mockUpdate.mockReturnValue({ set: mockSet });
    mockSet.mockReturnValue({ where: mockWhere });
    mockWhere.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ username: "alice" }]);
    mockRequireUser.mockResolvedValue({ id: "user-1" });
    mockSelectWhere.mockResolvedValue([{ passwordHash: "hash" }]);
    mockCheckThrottle.mockResolvedValue({ locked: false });
    mockReadPolicy.mockReset();
    mockReadPolicy.mockResolvedValue(DEFAULT_PASSWORD_POLICY);
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    vi.mocked(bcrypt.hash).mockResolvedValue("new-hash" as never);
    mockLockVersion.mockResolvedValue(true);
    mockRequireUser.mockResolvedValue({ id: "user-1", sessionVersion: 2 });
    mockTransaction.mockImplementation(async (callback) =>
      callback({
        select: () => ({ from: () => ({ where: mockSelectWhere }) }),
        update: mockUpdate,
        execute: mockSecurityExecute.mockResolvedValue([]),
      })
    );
  });

  it("rejects a session revoked while the action waited for its account lock", async () => {
    mockLockVersion.mockResolvedValue(false);
    await expect(changePassword({ currentPassword: "old", newPassword: "new-password" })).resolves.toEqual({
      error: "Session expired. Sign in again.",
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("updates the hash, signs out every device and sends the user to sign in again", async () => {
    await expect(changePassword({ currentPassword: "old", newPassword: "new-password" })).resolves.toEqual({});
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: "new-hash", totpPendingSecret: null })
    );
    expect(mockSecurityExecute).toHaveBeenCalledTimes(2);
    expect(mockClearFailures).toHaveBeenCalledWith([expect.objectContaining({ key: "pwchange:user-1" })]);
    expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/sign-in?notice=password-changed" });
  });

  it("records one password_changed event with the current username after revocation, before sign-out", async () => {
    await changePassword({ currentPassword: "old", newPassword: "new-password" });
    expect(mockRecordActivity).toHaveBeenCalledTimes(1);
    expect(mockRecordActivity).toHaveBeenCalledWith({
      type: "password_changed",
      actor: { id: "user-1", username: "alice" },
    });
    expect(JSON.stringify(mockRecordActivity.mock.calls)).not.toMatch(/hash|new-password/i);
    const [recorded] = mockRecordActivity.mock.invocationCallOrder;
    expect(mockSecurityExecute.mock.invocationCallOrder[1]).toBeLessThan(recorded);
    expect(recorded).toBeLessThan(mockSignOut.mock.invocationCallOrder[0]);
  });

  it("emits no separate logout event for the implied sign-out", async () => {
    await changePassword({ currentPassword: "old", newPassword: "new-password" });
    expect(mockRecordActivity.mock.calls.map(([event]) => event.type)).toEqual(["password_changed"]);
  });

  it("refuses a new password one character under the minimum and accepts one at it", async () => {
    await expect(changePassword({ currentPassword: "old", newPassword: "x".repeat(7) })).resolves.toEqual({
      error: "Password must be 8 to 20 characters.",
      policy: DEFAULT_PASSWORD_POLICY,
    });
    expect(mockSet).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();

    await expect(changePassword({ currentPassword: "old", newPassword: "x".repeat(8) })).resolves.toEqual({});
    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ passwordHash: "new-hash" }));
  });

  it("validates against the rules read at submission time and returns them on failure", async () => {
    const strict = { ...DEFAULT_PASSWORD_POLICY, minNumbers: 2 };
    mockReadPolicy.mockResolvedValue(strict);
    await expect(changePassword({ currentPassword: "old", newPassword: "no-numbers-here" })).resolves.toEqual({
      error: "Password must be 8 to 20 characters, with at least 2 numbers.",
      policy: strict,
    });
    await expect(changePassword({ currentPassword: "old", newPassword: "has-two-nums-12" })).resolves.toEqual({});
    expect(mockReadPolicy).toHaveBeenCalledTimes(2);
  });

  it("rejects a password beyond bcrypt's byte capacity with an explicit error and never hashes it", async () => {
    const result = await changePassword({ currentPassword: "old", newPassword: "😀".repeat(19) });
    expect(result.error).toMatch(/72 bytes/);
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  it("hashes with the shared cost and the password exactly as typed", async () => {
    await changePassword({ currentPassword: "old", newPassword: "  padded pass  " });
    expect(bcrypt.hash).toHaveBeenCalledWith("  padded pass  ", 10);
  });

  it("checks the throttle before reading the rules", async () => {
    mockCheckThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 60 });
    await changePassword({ currentPassword: "old", newPassword: "new-password" });
    expect(mockReadPolicy).not.toHaveBeenCalled();
  });

  it("refuses safely, without weaker fallback rules, when the rules cannot be read", async () => {
    mockReadPolicy.mockRejectedValue(new Error("db down"));
    const result = await changePassword({ currentPassword: "old", newPassword: "new-password" });
    expect(result.error).toMatch(/unavailable/i);
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("records nothing when the new password is refused, the current one is wrong, or the account is locked", async () => {
    await changePassword({ currentPassword: "old", newPassword: "short" });
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);
    await changePassword({ currentPassword: "bad", newPassword: "new-password" });
    mockCheckThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 60 });
    await changePassword({ currentPassword: "old", newPassword: "new-password" });
    mockCheckThrottle.mockResolvedValue({ locked: false });
    mockSelectWhere.mockResolvedValue([{ passwordHash: null }]);
    await changePassword({ currentPassword: "old", newPassword: "new-password" });
    expect(mockRecordActivity).not.toHaveBeenCalled();
  });

  it("records nothing when revoking sessions fails", async () => {
    mockSecurityExecute.mockRejectedValueOnce(new Error("db down"));
    await expect(changePassword({ currentPassword: "old", newPassword: "new-password" })).resolves.toEqual({
      error: "Something went wrong.",
    });
    expect(mockRecordActivity).not.toHaveBeenCalled();
  });

  it("records nothing when the update returned no row to name", async () => {
    mockReturning.mockResolvedValue([]);
    await changePassword({ currentPassword: "old", newPassword: "new-password" });
    expect(mockRecordActivity).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("keeps the outcome when the real recorder cannot schedule its write", async () => {
    const log = await breakRealRecorderScheduling();
    await expect(changePassword({ currentPassword: "old", newPassword: "new-password" })).resolves.toEqual({});
    expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/sign-in?notice=password-changed" });
    log.mockRestore();
  });

  it("records a failure when the current password is wrong", async () => {
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);
    await expect(changePassword({ currentPassword: "bad", newPassword: "new-password" })).resolves.toEqual({
      error: "Current password is incorrect.",
    });
    expect(mockRecordFailure).toHaveBeenCalledWith([expect.objectContaining({ key: "pwchange:user-1" })]);
    expect(mockBump).not.toHaveBeenCalled();
  });

  it("refuses to check the password while locked out", async () => {
    mockCheckThrottle.mockResolvedValue({ locked: true, retryAfterSeconds: 900 });
    await expect(changePassword({ currentPassword: "old", newPassword: "new-password" })).resolves.toEqual({
      error: "Too many attempts. Try again in 15 minutes.",
    });
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  it("does not revoke sessions when the update fails", async () => {
    mockReturning.mockRejectedValueOnce(new Error("db down"));
    await expect(changePassword({ currentPassword: "old", newPassword: "new-password" })).resolves.toEqual({
      error: "Something went wrong.",
    });
    expect(mockBump).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockRecordActivity).not.toHaveBeenCalled();
  });
});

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
