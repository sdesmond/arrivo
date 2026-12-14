import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  idempotent: vi.fn(),
  lockUser: vi.fn(),
  getUserById: vi.fn(),
  recordActivity: vi.fn(),
  revalidate: vi.fn(),
  encryptConfigured: vi.fn(),
  set: vi.fn(),
  returning: vi.fn(),
}));
vi.mock("@/db", () => ({ db: { transaction: mocks.transaction } }));
vi.mock("@/lib/api/idempotency", () => ({ withIdempotency: mocks.idempotent }));
vi.mock("@/lib/request-deadline", () => ({
  guardTransactionDeadline: (_transaction: unknown, work: () => Promise<unknown>) => work(),
}));
vi.mock("@/lib/row-locks", () => ({ lockUserForUpdate: mocks.lockUser }));
vi.mock("@/lib/queries", () => ({ getUserById: mocks.getUserById }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/field-encryption", () => ({
  isFieldEncryptionConfigured: mocks.encryptConfigured,
  encryptOptionalField: (value: string | null | undefined) => (value ? `enc:${value}` : value),
}));
import { ConflictError } from "./conflict-error";
import { TripNotFoundError } from "./trip-access";
import { ValidationFailedError } from "./validation-failed-error";
import { USERNAME_MAX_LENGTH } from "@/lib/username";
import { getProfile, updateProfile } from "./profile";

const actor = { userId: "user-1" };
let current: Record<string, unknown> | undefined;
let replayed: boolean;

beforeEach(() => {
  vi.clearAllMocks();
  replayed = false;
  current = { name: "Ada", username: "ada", warningThreshold: 80, dangerThreshold: 90 };
  mocks.encryptConfigured.mockReturnValue(true);
  mocks.returning.mockResolvedValue([{ name: "Ada", username: "ada" }]);
  mocks.set.mockReturnValue({ where: () => ({ returning: mocks.returning }) });
  const transaction = {
    select: () => ({ from: () => ({ where: async () => (current ? [current] : []) }) }),
    update: () => ({ set: mocks.set }),
  };
  mocks.transaction.mockImplementation(async (work: (tx: unknown) => unknown) => work(transaction));
  mocks.idempotent.mockImplementation(
    async (
      _tx: unknown,
      _input: unknown,
      steps: { authorize: () => Promise<void>; mutate: () => Promise<unknown> }
    ) => {
      await steps.authorize();
      return { value: await steps.mutate(), replayed };
    }
  );
});

it("reads the profile through getUserById", async () => {
  mocks.getUserById.mockResolvedValue({ id: "user-1" });
  await expect(getProfile(actor)).resolves.toEqual({ id: "user-1" });
  expect(mocks.getUserById).toHaveBeenCalledWith("user-1");
  await expect(getProfile(actor, { x: 1 })).rejects.toThrow();
  mocks.getUserById.mockResolvedValue(null);
  await expect(getProfile(actor)).rejects.toBeInstanceOf(TripNotFoundError);
});

it("returns a stored companion username longer than the write limit unchanged", async () => {
  const longUsername = "a".repeat(USERNAME_MAX_LENGTH + 10);
  mocks.getUserById.mockResolvedValue({
    id: "user-1",
    companions: [{ id: "c1", name: "Alex", username: longUsername }],
  });
  await expect(getProfile(actor)).resolves.toEqual({
    id: "user-1",
    companions: [{ id: "c1", name: "Alex", username: longUsername }],
  });
});

it("writes only the sent keys and normalizes the name", async () => {
  await updateProfile(actor, { name: "  " });
  expect(mocks.set).toHaveBeenCalledWith({ name: null });
  expect(mocks.lockUser).toHaveBeenCalled();
  expect(mocks.recordActivity).not.toHaveBeenCalled();
  expect(mocks.revalidate).toHaveBeenCalledWith("/profile");
  expect(mocks.revalidate).toHaveBeenCalledWith("/trips");
});

it("writes nothing for an empty body", async () => {
  await expect(updateProfile(actor, {})).resolves.toEqual({ name: "Ada", username: "ada" });
  expect(mocks.set).not.toHaveBeenCalled();
});

it("rejects unknown keys before writing", async () => {
  await expect(updateProfile(actor, { role: "admin" })).rejects.toThrow();
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("encrypts travel documents and clears them with null", async () => {
  await updateProfile(actor, { passportNumber: "P123", knownTravelerNumber: null });
  expect(mocks.set).toHaveBeenCalledWith({ passportNumber: "enc:P123", knownTravelerNumber: null });
});

it("clears the passport expiry with null", async () => {
  await updateProfile(actor, { passportExpiry: null });
  expect(mocks.set).toHaveBeenCalledWith({ passportExpiry: null });
});

it("refuses travel documents when no encryption key is set, but allows clearing", async () => {
  mocks.encryptConfigured.mockReturnValue(false);
  await expect(updateProfile(actor, { passportNumber: "P123" })).rejects.toMatchObject({
    fields: { passportNumber: [expect.any(String)] },
  });
  await expect(updateProfile(actor, { knownTravelerNumber: "K1" })).rejects.toMatchObject({
    fields: { knownTravelerNumber: [expect.any(String)] },
  });
  expect(mocks.set).not.toHaveBeenCalled();
  await expect(updateProfile(actor, { passportNumber: null })).resolves.toBeDefined();
});

it("names both travel document fields when both are refused", async () => {
  mocks.encryptConfigured.mockReturnValue(false);
  const refusal = updateProfile(actor, { passportNumber: "P", knownTravelerNumber: "K" });
  await expect(refusal).rejects.toBeInstanceOf(ValidationFailedError);
  await expect(refusal).rejects.toMatchObject({
    fields: { passportNumber: [expect.any(String)], knownTravelerNumber: [expect.any(String)] },
  });
});

it("answers a keyed replay with its stored result even after the encryption key is removed", async () => {
  mocks.encryptConfigured.mockReturnValue(false);
  // Like withIdempotency: authorize runs, then a stored response is returned without mutate.
  mocks.idempotent.mockImplementationOnce(
    async (_tx: unknown, _input: unknown, steps: { authorize: () => Promise<void> }) => {
      await steps.authorize();
      return { value: { name: "Ada", username: "ada" }, replayed: true };
    }
  );
  await expect(
    updateProfile(actor, { passportNumber: "P123" }, { key: "k1", method: "PATCH", path: "/api/v1/me" })
  ).resolves.toEqual({ name: "Ada", username: "ada" });
  expect(mocks.set).not.toHaveBeenCalled();
});

it("records the old username once after a real rename", async () => {
  mocks.returning.mockResolvedValue([{ name: "Ada", username: "new.name" }]);
  await updateProfile(actor, { username: " New.Name " });
  expect(mocks.set).toHaveBeenCalledWith({ username: "new.name" });
  expect(mocks.recordActivity).toHaveBeenCalledTimes(1);
  expect(mocks.recordActivity).toHaveBeenCalledWith({
    type: "username_changed",
    actor: { id: "user-1", username: "ada" },
  });
});

it("records nothing when the username is unchanged or the request is a replay", async () => {
  await updateProfile(actor, { username: "ADA" });
  expect(mocks.recordActivity).not.toHaveBeenCalled();
  replayed = true;
  mocks.returning.mockResolvedValue([{ name: "Ada", username: "new.name" }]);
  mocks.revalidate.mockClear();
  await updateProfile(actor, { username: "new.name" });
  expect(mocks.recordActivity).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
});

it("maps a unique violation to a conflict", async () => {
  mocks.returning.mockRejectedValue(new Error("Failed query", { cause: { code: "23505" } }));
  await expect(updateProfile(actor, { username: "bob" })).rejects.toEqual(new ConflictError("That username is taken."));
  expect(mocks.recordActivity).not.toHaveBeenCalled();
});

it("rethrows other failures", async () => {
  mocks.returning.mockRejectedValue(new Error("boom"));
  await expect(updateProfile(actor, { name: "x" })).rejects.toThrow("boom");
});

it("validates thresholds together against the stored values", async () => {
  await expect(updateProfile(actor, { warningThreshold: 95 })).rejects.toBeInstanceOf(ValidationFailedError);
  await expect(updateProfile(actor, { dangerThreshold: 70 })).rejects.toBeInstanceOf(ValidationFailedError);
  expect(mocks.set).not.toHaveBeenCalled();
  await updateProfile(actor, { warningThreshold: 50, dangerThreshold: 60 });
  expect(mocks.set).toHaveBeenCalledWith({ warningThreshold: 50, dangerThreshold: 60 });
  current = { ...current, warningThreshold: null, dangerThreshold: null };
  await expect(updateProfile(actor, { warningThreshold: 91 })).rejects.toBeInstanceOf(ValidationFailedError);
});

it("answers not found when the user row is gone", async () => {
  current = undefined;
  await expect(updateProfile(actor, { name: "x" })).rejects.toBeInstanceOf(TripNotFoundError);
});
