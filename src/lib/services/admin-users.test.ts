// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityEventType, AdminDeletionFailure, type AdminDeletionPreview } from "@/data/types";

const mocks = vi.hoisted(() => ({
  previewAccountDeletionAsAdmin: vi.fn(),
  deleteAccountAsAdmin: vi.fn(),
  runAccountDeletionEffects: vi.fn(),
  revalidatePath: vi.fn(),
  endApiSession: vi.fn(),
}));
vi.mock("@/db", () => ({ db: { id: "db" } }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/account-deletion", () => ({
  previewAccountDeletionAsAdmin: mocks.previewAccountDeletionAsAdmin,
  deleteAccountAsAdmin: mocks.deleteAccountAsAdmin,
}));
vi.mock("@/lib/account-deletion-effects", () => ({ runAccountDeletionEffects: mocks.runAccountDeletionEffects }));
vi.mock("@/lib/api/session", () => ({ endApiSession: mocks.endApiSession }));

import { db } from "@/db";
import { AdminForbiddenError, AdminUnavailableError, ApiError } from "@/lib/api/errors";
import { ConflictError } from "./conflict-error";
import { deleteAdminAccount, previewAdminAccountDeletion } from "./admin-users";

const actor = { userId: "admin-1", sessionVersion: 3 };
const adminActor = { id: "admin-1", sessionVersion: 3 };
const preview: AdminDeletionPreview = {
  userId: "user-2",
  username: "sam",
  setupComplete: true,
  transferredTripCount: 1,
  deletedTripCount: 2,
  fingerprint: "fp-1",
};

function deleted(setupComplete: boolean, accountId = "user-2") {
  return {
    ok: true,
    summary: { account: { id: accountId, username: "sam" } },
    actor: { id: "admin-1", username: "ada" },
    setupComplete,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.endApiSession.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in" });
});

describe("previewAdminAccountDeletion", () => {
  it("returns the preview with its fingerprint and writes nothing", async () => {
    mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: true, preview });
    await expect(previewAdminAccountDeletion(actor, "user-2")).resolves.toEqual(preview);
    expect(mocks.previewAccountDeletionAsAdmin).toHaveBeenCalledExactlyOnceWith(db, adminActor, "user-2");
    expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("passes no session version when the actor has none", async () => {
    mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: true, preview });
    await previewAdminAccountDeletion({ userId: "admin-1" }, "user-2");
    expect(mocks.previewAccountDeletionAsAdmin).toHaveBeenCalledWith(db, { id: "admin-1" }, "user-2");
  });

  it("answers a missing or moved target as a stale 409 and refreshes Users", async () => {
    mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Changed });
    const error = await previewAdminAccountDeletion(actor, "user-2").catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "conflict", stale: true });
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
  });

  it("answers the last finished admin as a 409 without stale", async () => {
    mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.LastAdmin });
    const error = await previewAdminAccountDeletion(actor, "user-2").catch((caught) => caught);
    expect(error).toBeInstanceOf(ConflictError);
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
  });

  it("refuses an admin who lost access as forbidden and refreshes Users", async () => {
    mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Forbidden });
    await expect(previewAdminAccountDeletion(actor, "user-2")).rejects.toBeInstanceOf(AdminForbiddenError);
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
  });

  it.each([AdminDeletionFailure.AppUnavailable, AdminDeletionFailure.Retry])(
    "maps %s to AdminUnavailableError without refreshing Users",
    async (reason) => {
      mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason });
      await expect(previewAdminAccountDeletion(actor, "user-2")).rejects.toMatchObject({
        name: "AdminUnavailableError",
        reason,
      });
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    }
  );
});

describe("deleteAdminAccount", () => {
  it("deletes a completed account, runs effects after commit, then answers identity only", async () => {
    mocks.deleteAccountAsAdmin.mockResolvedValue(deleted(true));
    await expect(deleteAdminAccount(actor, "user-2", "fp-1")).resolves.toEqual({ userId: "user-2", username: "sam" });
    expect(mocks.deleteAccountAsAdmin).toHaveBeenCalledExactlyOnceWith(db, adminActor, "user-2", "fp-1");
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
    expect(mocks.runAccountDeletionEffects).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ account: { id: "user-2", username: "sam" } }),
      {
        type: ActivityEventType.AccountDeletedByAdmin,
        actor: { id: "admin-1", username: "ada" },
        target: { id: "user-2", username: "sam" },
      }
    );
    expect(mocks.endApiSession).not.toHaveBeenCalled();
  });

  it("records a pending account as PendingAccountDeleted", async () => {
    mocks.deleteAccountAsAdmin.mockResolvedValue(deleted(false));
    await deleteAdminAccount(actor, "user-2", "fp-1");
    expect(mocks.runAccountDeletionEffects).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: ActivityEventType.PendingAccountDeleted })
    );
  });

  it("ends the session after the effects when the admin deleted their own account", async () => {
    mocks.deleteAccountAsAdmin.mockResolvedValue(deleted(true, "admin-1"));
    await expect(deleteAdminAccount(actor, "admin-1", "fp-1")).resolves.toEqual({
      signedOut: true,
      redirectTo: "/sign-in",
    });
    expect(mocks.endApiSession).toHaveBeenCalledExactlyOnceWith("/sign-in");
    expect(mocks.runAccountDeletionEffects).toHaveBeenCalledBefore(mocks.endApiSession);
  });

  it("still answers success and ends a self-deleting session when an effect fails after the commit", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.deleteAccountAsAdmin.mockResolvedValue(deleted(true, "admin-1"));
    mocks.runAccountDeletionEffects.mockRejectedValue(new Error("mail down"));
    await expect(deleteAdminAccount(actor, "admin-1", "fp-1")).resolves.toEqual({
      signedOut: true,
      redirectTo: "/sign-in",
    });
    expect(mocks.endApiSession).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("answers moved outcomes as a stale 409 with nothing written and no refresh when a new preview exists", async () => {
    mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Changed, preview });
    const error = await deleteAdminAccount(actor, "user-2", "old").catch((caught) => caught);
    expect(error).toMatchObject({ status: 409, code: "conflict", stale: true });
    expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("answers a missing target as a stale 409 and refreshes Users", async () => {
    mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Changed });
    const error = await deleteAdminAccount(actor, "gone", "fp-1").catch((caught) => caught);
    expect(error).toMatchObject({ status: 409, code: "conflict", stale: true });
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
  });

  it("answers the last finished admin as a 409 conflict without stale", async () => {
    mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.LastAdmin });
    const error = await deleteAdminAccount(actor, "user-2", "fp-1").catch((caught) => caught);
    expect(error).toBeInstanceOf(ConflictError);
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
  });

  it("refuses a lost admin as forbidden", async () => {
    mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason: AdminDeletionFailure.Forbidden });
    await expect(deleteAdminAccount(actor, "user-2", "fp-1")).rejects.toBeInstanceOf(AdminForbiddenError);
  });

  it.each([AdminDeletionFailure.AppUnavailable, AdminDeletionFailure.Retry])(
    "maps %s to unavailable",
    async (reason) => {
      mocks.deleteAccountAsAdmin.mockResolvedValue({ ok: false, reason });
      await expect(deleteAdminAccount(actor, "user-2", "fp-1")).rejects.toBeInstanceOf(AdminUnavailableError);
      expect(mocks.runAccountDeletionEffects).not.toHaveBeenCalled();
    }
  );
});
