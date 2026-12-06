// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ActivityEventType,
  AddUserFailure,
  AdminDeletionFailure,
  RoleChangeFailure,
  type AdminDeletionPreview,
} from "@/data/types";

const mocks = vi.hoisted(() => ({
  previewAccountDeletionAsAdmin: vi.fn(),
  deleteAccountAsAdmin: vi.fn(),
  runAccountDeletionEffects: vi.fn(),
  revalidatePath: vi.fn(),
  endApiSession: vi.fn(),
  addUser: vi.fn(),
  listAppUsers: vi.fn(),
  recordActivity: vi.fn(),
  changeUserRole: vi.fn(),
  saveMfaPolicyAsAdmin: vi.fn(),
  issuePasswordReset: vi.fn(),
  regenerateSetupLink: vi.fn(),
}));
vi.mock("@/db", () => ({ db: { id: "db" } }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/account-deletion-admin", () => ({
  previewAccountDeletionAsAdmin: mocks.previewAccountDeletionAsAdmin,
  deleteAccountAsAdmin: mocks.deleteAccountAsAdmin,
}));
vi.mock("@/lib/account-deletion-effects", () => ({ runAccountDeletionEffects: mocks.runAccountDeletionEffects }));
vi.mock("@/lib/account-creation", () => ({ addUser: mocks.addUser }));
vi.mock("@/lib/app-users", () => ({ listAppUsers: mocks.listAppUsers }));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.recordActivity }));
vi.mock("@/lib/account-role-changes", () => ({ changeUserRole: mocks.changeUserRole }));
vi.mock("@/lib/password-reset-issuance", () => ({ issuePasswordReset: mocks.issuePasswordReset }));
vi.mock("@/lib/setup-link-regeneration", () => ({ regenerateSetupLink: mocks.regenerateSetupLink }));
vi.mock("@/lib/services/admin-security", () => ({ saveMfaPolicyAsAdmin: mocks.saveMfaPolicyAsAdmin }));
vi.mock("@/lib/api/session", () => ({ endApiSession: mocks.endApiSession }));

import { db } from "@/db";
import { AdminForbiddenError, AdminUnavailableError, ApiError, OriginUnavailableError } from "@/lib/api/errors";
import { ValidationFailedError } from "./validation-failed-error";
import { ConflictError } from "./conflict-error";
import {
  addAdminUser,
  changeAdminUserRole,
  checkAdminSetupLinkTarget,
  checkUsernameAvailable,
  deleteAdminAccount,
  issueAdminPasswordReset,
  previewAdminAccountDeletion,
  regenerateAdminSetupLink,
  saveAdminUserMfaRequirement,
} from "./admin-users";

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

describe("checkUsernameAvailable", () => {
  it("compares the normalized name", async () => {
    mocks.listAppUsers.mockResolvedValue([{ username: "alex.q" }]);
    await expect(checkUsernameAvailable(" Alex.Q ")).resolves.toEqual({ available: false });
    await expect(checkUsernameAvailable("sam")).resolves.toEqual({ available: true });
  });
});

describe("addAdminUser", () => {
  const added = {
    ok: true,
    userId: "new-1",
    username: "alex.q",
    token: "secret-token",
    expiresAt: "2026-12-06T00:00:00.000Z",
    actor: { id: "admin-1", username: "ada" },
  };

  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
    mocks.addUser.mockResolvedValue(added);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("creates the account, refreshes Users, records two events and returns the link once", async () => {
    const result = await addAdminUser(actor, " Alex.Q ");
    expect(mocks.addUser).toHaveBeenCalledExactlyOnceWith(db, adminActor, { username: " Alex.Q " });
    expect(result).toEqual({
      userId: "new-1",
      username: "alex.q",
      setupUrl: "https://arrivo.example/account-setup/open?token=secret-token",
      expiresAt: added.expiresAt,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
    const target = { id: "new-1", username: "alex.q" };
    expect(mocks.recordActivity).toHaveBeenNthCalledWith(1, {
      type: ActivityEventType.AccountCreated,
      actor: added.actor,
      target,
    });
    expect(mocks.recordActivity).toHaveBeenNthCalledWith(2, {
      type: ActivityEventType.SetupLinkGenerated,
      actor: added.actor,
      target,
    });
    expect(JSON.stringify(mocks.recordActivity.mock.calls)).not.toContain("secret-token");
  });

  it("refuses without a trusted origin before writing anything", async () => {
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("AUTH_URL", "");
    await expect(addAdminUser(actor, "alex.q")).rejects.toBeInstanceOf(OriginUnavailableError);
    expect(mocks.addUser).not.toHaveBeenCalled();
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("maps an invalid username to a validation failure keyed by username", async () => {
    mocks.addUser.mockResolvedValue({
      ok: false,
      reason: AddUserFailure.InvalidUsername,
      message: "Enter a username.",
    });
    const error = await addAdminUser(actor, "!").catch((caught) => caught);
    expect(error).toBeInstanceOf(ValidationFailedError);
    expect(error.fields).toEqual({ username: ["Enter a username."] });
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("maps a taken username to a conflict", async () => {
    mocks.addUser.mockResolvedValue({ ok: false, reason: AddUserFailure.UsernameTaken });
    await expect(addAdminUser(actor, "alex.q")).rejects.toBeInstanceOf(ConflictError);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("maps a lost admin to forbidden", async () => {
    mocks.addUser.mockResolvedValue({ ok: false, reason: AddUserFailure.Forbidden });
    await expect(addAdminUser(actor, "alex.q")).rejects.toBeInstanceOf(AdminForbiddenError);
  });

  it.each([AddUserFailure.AppUnavailable, AddUserFailure.Retry])("maps %s to AdminUnavailableError", async (reason) => {
    mocks.addUser.mockResolvedValue({ ok: false, reason });
    await expect(addAdminUser(actor, "alex.q")).rejects.toMatchObject({ name: "AdminUnavailableError", reason });
  });
});

describe("changeAdminUserRole", () => {
  const changedOutcome = (changed: boolean) => ({
    ok: true,
    userId: "user-2",
    role: "admin",
    changed,
    actor: { id: "admin-1", username: "ada" },
    target: { id: "user-2", username: "sam" },
  });

  it("changes the role, revalidates and records one event", async () => {
    mocks.changeUserRole.mockResolvedValue(changedOutcome(true));
    await expect(changeAdminUserRole(actor, "user-2", "admin")).resolves.toEqual({
      userId: "user-2",
      role: "admin",
      changed: true,
    });
    expect(mocks.changeUserRole).toHaveBeenCalledExactlyOnceWith(db, adminActor, {
      targetUserId: "user-2",
      role: "admin",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
    expect(mocks.recordActivity).toHaveBeenCalledExactlyOnceWith({
      type: ActivityEventType.RoleChanged,
      actor: { id: "admin-1", username: "ada" },
      target: { id: "user-2", username: "sam" },
    });
  });

  it("records nothing for the same role", async () => {
    mocks.changeUserRole.mockResolvedValue(changedOutcome(false));
    await expect(changeAdminUserRole(actor, "user-2", "admin")).resolves.toMatchObject({ changed: false });
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("maps a role the store refuses to a 422 keyed by role", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: RoleChangeFailure.InvalidRole });
    const error = await changeAdminUserRole(actor, "user-2", "owner").catch((caught) => caught);
    expect(error).toBeInstanceOf(ValidationFailedError);
    expect(error.fields).toHaveProperty("role");
  });

  it("maps a missing user to 404 not_found", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: RoleChangeFailure.NotFound });
    await expect(changeAdminUserRole(actor, "user-2", "admin")).rejects.toMatchObject({
      status: 404,
      code: "not_found",
    });
  });

  it("maps the last admin to a conflict with the dialog message", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: RoleChangeFailure.LastAdmin });
    const error = await changeAdminUserRole(actor, "user-2", "member").catch((caught) => caught);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe("Make another user an admin first.");
  });

  it("maps an unfinished account to a conflict", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: RoleChangeFailure.UnfinishedAccount });
    await expect(changeAdminUserRole(actor, "user-2", "admin")).rejects.toBeInstanceOf(ConflictError);
  });

  it("maps a lost admin to forbidden", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: RoleChangeFailure.Forbidden });
    await expect(changeAdminUserRole(actor, "user-2", "admin")).rejects.toBeInstanceOf(AdminForbiddenError);
  });

  it.each([RoleChangeFailure.AppUnavailable, RoleChangeFailure.Retry])(
    "maps %s to AdminUnavailableError",
    async (reason) => {
      mocks.changeUserRole.mockResolvedValue({ ok: false, reason });
      await expect(changeAdminUserRole(actor, "user-2", "admin")).rejects.toMatchObject({
        name: "AdminUnavailableError",
        reason,
      });
    }
  );
});

describe("saveAdminUserMfaRequirement", () => {
  it("delegates to the policy service with the target user", async () => {
    mocks.saveMfaPolicyAsAdmin.mockResolvedValue({ required: true });
    await expect(saveAdminUserMfaRequirement(actor, "user-2", { required: true, expected: false })).resolves.toEqual({
      required: true,
    });
    expect(mocks.saveMfaPolicyAsAdmin).toHaveBeenCalledExactlyOnceWith(actor, {
      required: true,
      expected: false,
      targetUserId: "user-2",
    });
  });
});

describe.each([
  {
    name: "issueAdminPasswordReset",
    run: issueAdminPasswordReset,
    store: mocks.issuePasswordReset,
    event: ActivityEventType.PasswordResetLinkGenerated,
    urlKey: "resetUrl",
    path: "account-reset",
    revalidates: false,
  },
  {
    name: "regenerateAdminSetupLink",
    run: regenerateAdminSetupLink,
    store: mocks.regenerateSetupLink,
    event: ActivityEventType.SetupLinkRegenerated,
    urlKey: "setupUrl",
    path: "account-setup",
    revalidates: true,
  },
])("$name", ({ run, store, event, urlKey, path, revalidates }) => {
  const issued = {
    ok: true,
    userId: "user-2",
    username: "sam",
    token: "secret token",
    expiresAt: "2026-12-06T00:00:00.000Z",
    actor: { id: "admin-1", username: "ada" },
  };
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
    store.mockResolvedValue(issued);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("issues the link, records one identity-only event and returns the link once", async () => {
    const result = await run(actor, "user-2");
    expect(result).toEqual({
      userId: "user-2",
      username: "sam",
      [urlKey]: `https://arrivo.example/${path}/open?token=secret%20token`,
      expiresAt: issued.expiresAt,
    });
    expect(mocks.recordActivity).toHaveBeenCalledExactlyOnceWith({
      type: event,
      actor: issued.actor,
      target: { id: "user-2", username: "sam" },
    });
    expect(JSON.stringify(mocks.recordActivity.mock.calls)).not.toContain("secret");
    if (revalidates) expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/admin/users");
    else expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses without a trusted origin before writing anything", async () => {
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("AUTH_URL", "");
    await expect(run(actor, "user-2")).rejects.toBeInstanceOf(OriginUnavailableError);
    expect(store).not.toHaveBeenCalled();
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("maps a changed state to a stale 409 and records nothing", async () => {
    store.mockResolvedValue({ ok: false, reason: "changed-state" });
    const error = await run(actor, "user-2").catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "conflict", stale: true });
    expect(mocks.recordActivity).not.toHaveBeenCalled();
  });

  it("maps a lost admin to forbidden", async () => {
    store.mockResolvedValue({ ok: false, reason: "forbidden" });
    await expect(run(actor, "user-2")).rejects.toBeInstanceOf(AdminForbiddenError);
  });

  it.each(["app-unavailable", "retry"])("maps %s to AdminUnavailableError", async (reason) => {
    store.mockResolvedValue({ ok: false, reason });
    await expect(run(actor, "user-2")).rejects.toMatchObject({ name: "AdminUnavailableError", reason });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});

it("passes the actor with its session version to the reset and regeneration stores", async () => {
  vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
  const issued = {
    ok: true,
    userId: "u",
    username: "s",
    token: "t",
    expiresAt: "x",
    actor: { id: "a", username: "b" },
  };
  mocks.issuePasswordReset.mockResolvedValue(issued);
  mocks.regenerateSetupLink.mockResolvedValue(issued);
  await issueAdminPasswordReset(actor, "user-2");
  await regenerateAdminSetupLink(actor, "user-2");
  expect(mocks.issuePasswordReset).toHaveBeenCalledExactlyOnceWith(db, adminActor, "user-2");
  expect(mocks.regenerateSetupLink).toHaveBeenCalledExactlyOnceWith(db, adminActor, "user-2");
  vi.unstubAllEnvs();
});

describe("checkAdminSetupLinkTarget", () => {
  it("reads an unfinished account with its expiry", async () => {
    mocks.listAppUsers.mockResolvedValue([
      { id: "user-2", setupComplete: false, setupExpiresAt: "2026-12-06T00:00:00.000Z" },
    ]);
    await expect(checkAdminSetupLinkTarget("user-2")).resolves.toEqual({
      userId: "user-2",
      state: "unfinished",
      setupExpiresAt: "2026-12-06T00:00:00.000Z",
    });
  });

  it("reads an unfinished account without an expiry", async () => {
    mocks.listAppUsers.mockResolvedValue([{ id: "user-2", setupComplete: false }]);
    await expect(checkAdminSetupLinkTarget("user-2")).resolves.toEqual({ userId: "user-2", state: "unfinished" });
  });

  it("reads a completed account without an expiry", async () => {
    mocks.listAppUsers.mockResolvedValue([
      { id: "user-2", setupComplete: true, setupExpiresAt: "2026-12-06T00:00:00.000Z" },
    ]);
    await expect(checkAdminSetupLinkTarget("user-2")).resolves.toEqual({ userId: "user-2", state: "completed" });
  });

  it("finds an existing account from an uppercase id, which the contract accepts", async () => {
    const id = "00000000-0000-4000-8000-00000000000b";
    mocks.listAppUsers.mockResolvedValue([{ id, setupComplete: false }]);
    await expect(checkAdminSetupLinkTarget(id.toUpperCase())).resolves.toEqual({ userId: id, state: "unfinished" });
  });

  it("answers a missing account as a state, not an error", async () => {
    mocks.listAppUsers.mockResolvedValue([]);
    await expect(checkAdminSetupLinkTarget("user-9")).resolves.toEqual({ userId: "user-9", state: "missing" });
  });
});

describe("a failing revalidatePath", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.revalidatePath.mockImplementation(() => {
      throw new Error("cache unavailable");
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    mocks.revalidatePath.mockReset();
  });

  const identities = { actor: { id: "admin-1", username: "ada" }, target: { id: "user-2", username: "sam" } };
  const cases = [
    {
      name: "adding a user",
      arrange: () =>
        mocks.addUser.mockResolvedValue({
          ok: true,
          userId: "user-2",
          username: "sam",
          token: "t",
          expiresAt: "x",
          actor: identities.actor,
        }),
      run: () => addAdminUser(actor, "sam"),
      expected: {
        userId: "user-2",
        username: "sam",
        setupUrl: "https://arrivo.example/account-setup/open?token=t",
        expiresAt: "x",
      },
    },
    {
      name: "changing a role",
      arrange: () =>
        mocks.changeUserRole.mockResolvedValue({
          ok: true,
          userId: "user-2",
          role: "admin",
          changed: true,
          ...identities,
        }),
      run: () => changeAdminUserRole(actor, "user-2", "admin"),
      expected: { userId: "user-2", role: "admin", changed: true },
    },
    {
      name: "regenerating a setup link",
      arrange: () =>
        mocks.regenerateSetupLink.mockResolvedValue({
          ok: true,
          userId: "user-2",
          username: "sam",
          token: "t",
          expiresAt: "x",
          actor: identities.actor,
        }),
      run: () => regenerateAdminSetupLink(actor, "user-2"),
      expected: {
        userId: "user-2",
        username: "sam",
        setupUrl: "https://arrivo.example/account-setup/open?token=t",
        expiresAt: "x",
      },
    },
    {
      name: "deleting an account",
      arrange: () => mocks.deleteAccountAsAdmin.mockResolvedValue(deleted(true)),
      run: () => deleteAdminAccount(actor, "user-2", "fp-1"),
      expected: { userId: "user-2", username: "sam" },
    },
  ];

  it.each(cases)("still answers the committed result after $name", async ({ arrange, run, expected }) => {
    arrange();
    await expect(run()).resolves.toEqual(expected);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("records the activity of a committed change even though the refresh failed", async () => {
    mocks.changeUserRole.mockResolvedValue({
      ok: true,
      userId: "user-2",
      role: "admin",
      changed: true,
      ...identities,
    });
    await changeAdminUserRole(actor, "user-2", "admin");
    expect(mocks.recordActivity).toHaveBeenCalledExactlyOnceWith({
      type: ActivityEventType.RoleChanged,
      ...identities,
    });
  });

  it.each([
    [AdminDeletionFailure.Changed, { status: 409, code: "conflict", stale: true }],
    [AdminDeletionFailure.Forbidden, { name: "AdminForbiddenError" }],
  ])("still answers the mapped refusal for %s", async (reason, expected) => {
    mocks.previewAccountDeletionAsAdmin.mockResolvedValue({ ok: false, reason });
    const error = await previewAdminAccountDeletion(actor, "user-2").catch((caught) => caught);
    expect(error).toMatchObject(expected);
    expect(console.warn).toHaveBeenCalledOnce();
  });
});

describe("an activity recorder that cannot schedule its write", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  // The real recorder calls `after()`, which throws outside a request; it must log that and never fail the caller.
  async function useRealRecorder() {
    const real = await vi.importActual<typeof import("@/lib/activity")>("@/lib/activity");
    mocks.recordActivity.mockImplementation(real.recordActivity);
  }
  const identities = { actor: { id: "admin-1", username: "ada" }, target: { id: "user-2", username: "sam" } };

  it("does not undo an added user", async () => {
    await useRealRecorder();
    mocks.addUser.mockResolvedValue({
      ok: true,
      userId: "user-2",
      username: "sam",
      token: "t",
      expiresAt: "x",
      actor: identities.actor,
    });
    await expect(addAdminUser(actor, "sam")).resolves.toMatchObject({ userId: "user-2" });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[activity] schedule failed"));
  });

  it("does not undo a role change", async () => {
    await useRealRecorder();
    mocks.changeUserRole.mockResolvedValue({
      ok: true,
      userId: "user-2",
      role: "admin",
      changed: true,
      ...identities,
    });
    await expect(changeAdminUserRole(actor, "user-2", "admin")).resolves.toEqual({
      userId: "user-2",
      role: "admin",
      changed: true,
    });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[activity] schedule failed"));
  });
});
