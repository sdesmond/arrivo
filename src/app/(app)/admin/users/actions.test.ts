// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
const {
  nextAfter,
  requireAdmin,
  regenerateSetupLink,
  issuePasswordReset,
  listAppUsers,
  revalidatePath,
  recordActivity,
  database,
} = vi.hoisted(() => ({
  nextAfter: vi.fn(),
  recordActivity: vi.fn(),
  requireAdmin: vi.fn(),
  regenerateSetupLink: vi.fn(),
  issuePasswordReset: vi.fn(),
  listAppUsers: vi.fn(),
  revalidatePath: vi.fn(),
  database: {},
}));
vi.mock("@/lib/auth-helpers", () => ({ requireAdmin }));
vi.mock("@/lib/setup-link-regeneration", () => ({ regenerateSetupLink }));
vi.mock("@/lib/password-reset-issuance", () => ({ issuePasswordReset }));
vi.mock("@/db", () => ({ db: database }));
vi.mock("@/lib/activity", () => ({ recordActivity }));
vi.mock("next/server", () => ({ after: nextAfter }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/app-users", () => ({ listAppUsers }));
import { regenerateSetupLinkAction, checkSetupLinkTargetAction, issuePasswordResetAction } from "./actions";

describe("issuePasswordResetAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue({ id: "actor", sessionVersion: 2 });
    vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
    vi.stubEnv("AUTH_URL", "");
  });
  it("returns the reset link once and records only identities", async () => {
    issuePasswordReset.mockResolvedValue({
      ok: true,
      userId: "target",
      username: "alex",
      token: "secret",
      expiresAt: "2026-10-29T13:00:00Z",
      actor: { id: "actor", username: "admin" },
    });
    expect(await issuePasswordResetAction("target")).toEqual({
      ok: true,
      userId: "target",
      username: "alex",
      resetUrl: "https://arrivo.example/account-reset/open?token=secret",
      expiresAt: "2026-10-29T13:00:00Z",
    });
    expect(JSON.stringify(recordActivity.mock.calls)).not.toContain("secret");
  });
  it("does not issue without a trusted origin", async () => {
    vi.stubEnv("NEXTAUTH_URL", "");
    expect(await issuePasswordResetAction("target")).toMatchObject({ ok: false, reason: "origin-unavailable" });
    expect(issuePasswordReset).not.toHaveBeenCalled();
  });
  it("returns the committed link when Activity scheduling fails", async () => {
    issuePasswordReset.mockResolvedValue({
      ok: true,
      userId: "target",
      username: "alex",
      token: "secret",
      expiresAt: "2026-10-29T13:00:00Z",
      actor: { id: "actor", username: "admin" },
    });
    const actual = await vi.importActual<typeof import("@/lib/activity")>("@/lib/activity");
    recordActivity.mockImplementation(actual.recordActivity);
    nextAfter.mockImplementation(() => {
      throw new Error("unavailable");
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await issuePasswordResetAction("target")).toMatchObject({
      ok: true,
      resetUrl: expect.stringContaining("secret"),
    });
    log.mockRestore();
    recordActivity.mockReset();
    nextAfter.mockReset();
  });
});

describe("setup link regeneration actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordActivity.mockReset();
    requireAdmin.mockResolvedValue({ id: "actor", sessionVersion: 2 });
    vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example");
    vi.stubEnv("AUTH_URL", "");
  });
  it("returns one link and records only committed regeneration identities", async () => {
    regenerateSetupLink.mockResolvedValue({
      ok: true,
      userId: "target",
      username: "pending",
      token: "secret",
      expiresAt: "expiry",
      actor: { id: "actor", username: "admin" },
    });
    expect(await regenerateSetupLinkAction("target")).toEqual({
      ok: true,
      userId: "target",
      username: "pending",
      setupUrl: "https://arrivo.example/account-setup/open?token=secret",
      expiresAt: "expiry",
    });
    expect(regenerateSetupLink).toHaveBeenCalledWith(database, "actor", "target");
    expect(recordActivity.mock.calls).toEqual([
      [
        {
          type: "setup_link_regenerated",
          actor: { id: "actor", username: "admin" },
          target: { id: "target", username: "pending" },
        },
      ],
    ]);
    expect(JSON.stringify(recordActivity.mock.calls)).not.toContain("secret");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/users");
  });
  it("refuses unconfigured origin without writes or events", async () => {
    vi.stubEnv("NEXTAUTH_URL", "");
    expect(await regenerateSetupLinkAction("target")).toMatchObject({
      ok: false,
      reason: "origin-unavailable",
      message: expect.stringMatching(/NEXTAUTH_URL.*AUTH_URL/),
    });
    expect(regenerateSetupLink).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
  });
  it.each(["forbidden", "changed-state", "app-unavailable", "retry"])("passes %s without Activity", async (reason) => {
    regenerateSetupLink.mockResolvedValue({ ok: false, reason });
    expect(await regenerateSetupLinkAction("target")).toEqual({ ok: false, reason });
    expect(recordActivity).not.toHaveBeenCalled();
  });
  it.each(["unfinished", "completed", "missing"])(
    "reads authoritative %s state by immutable ID without token",
    async (state) => {
      listAppUsers.mockResolvedValue(
        state === "missing"
          ? []
          : [{ id: "target", username: "renamed", setupComplete: state === "completed", setupExpiresAt: "expiry" }]
      );
      expect(await checkSetupLinkTargetAction("target")).toEqual({
        userId: "target",
        state,
        ...(state === "unfinished" ? { setupExpiresAt: "expiry" } : {}),
      });
      expect(regenerateSetupLink).not.toHaveBeenCalled();
      expect(recordActivity).not.toHaveBeenCalled();
    }
  );
  it("denies mutation and reconciliation before access", async () => {
    requireAdmin.mockRejectedValue(new Error("404"));
    await expect(regenerateSetupLinkAction("target")).rejects.toThrow("404");
    await expect(checkSetupLinkTargetAction("target")).rejects.toThrow("404");
    expect(regenerateSetupLink).not.toHaveBeenCalled();
    expect(listAppUsers).not.toHaveBeenCalled();
  });
  it("propagates unknown mutation and read failures without recording", async () => {
    regenerateSetupLink.mockRejectedValue(new Error("unavailable"));
    listAppUsers.mockRejectedValue(new Error("unavailable"));
    await expect(regenerateSetupLinkAction("target")).rejects.toThrow("unavailable");
    await expect(checkSetupLinkTargetAction("target")).rejects.toThrow("unavailable");
    expect(recordActivity).not.toHaveBeenCalled();
  });
  it("keeps committed link success when Activity scheduling fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const actual = await vi.importActual<typeof import("@/lib/activity")>("@/lib/activity");
    recordActivity.mockImplementation(actual.recordActivity);
    nextAfter.mockImplementation(() => {
      throw new Error("outside request scope");
    });
    regenerateSetupLink.mockResolvedValue({
      ok: true,
      userId: "target",
      username: "pending",
      token: "secret",
      expiresAt: "expiry",
      actor: { id: "actor", username: "admin" },
    });
    await expect(regenerateSetupLinkAction("target")).resolves.toMatchObject({ ok: true, userId: "target" });
    log.mockRestore();
  });
});
