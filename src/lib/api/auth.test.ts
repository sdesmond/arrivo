import { expect, it, vi } from "vitest";
import { cookies } from "next/headers";
const { auth, isAppAdmin } = vi.hoisted(() => ({ auth: vi.fn(), isAppAdmin: vi.fn() }));
vi.mock("@/auth", () => ({ auth }));
const { resolveRows } = vi.hoisted(() => ({ resolveRows: vi.fn() }));
vi.mock("@/db", () => ({ db: { select: () => ({ from: () => ({ innerJoin: () => ({ where: resolveRows }) }) }) } }));
vi.mock("@/lib/app-roles", () => ({ isAppAdmin }));
import { requireApiAdmin, requireApiUser } from "./auth";
import { AdminForbiddenError } from "./errors";
it("rejects absent, revoked, and enrollment-only sessions", async () => {
  for (const session of [null, { user: {} }]) {
    auth.mockResolvedValue(session);
    await expect(requireApiUser()).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
  }
  auth.mockResolvedValue({ user: { id: "user", mfaEnrollmentRequired: true } });
  await expect(requireApiUser()).rejects.toMatchObject({ status: 403, code: "mfa_enrollment_required" });
});
it("returns an explicit actor", async () => {
  auth.mockResolvedValue({ user: { id: "user" } });
  await expect(requireApiUser()).resolves.toStrictEqual({ userId: "user" });
});
it("carries the session version when the session has one", async () => {
  auth.mockResolvedValue({ user: { id: "user", sessionVersion: 4 } });
  await expect(requireApiUser()).resolves.toStrictEqual({ userId: "user", sessionVersion: 4 });
});
it("lets an enrollment-only session through only when the route allows it", async () => {
  auth.mockResolvedValue({ user: { id: "user", sessionVersion: 1, mfaEnrollmentRequired: true } });
  await expect(requireApiUser({ allowEnrollment: true })).resolves.toStrictEqual({ userId: "user", sessionVersion: 1 });
  await expect(requireApiUser({ allowEnrollment: false })).rejects.toMatchObject({ code: "mfa_enrollment_required" });
  auth.mockResolvedValue(null);
  await expect(requireApiUser({ allowEnrollment: true })).rejects.toMatchObject({ status: 401 });
});
it("lets an admin actor through the admin guard", async () => {
  isAppAdmin.mockResolvedValue(true);
  await expect(requireApiAdmin({ userId: "admin" })).resolves.toBeUndefined();
  expect(isAppAdmin).toHaveBeenCalledWith("admin");
});
it("refuses a non-admin actor with AdminForbiddenError", async () => {
  isAppAdmin.mockResolvedValue(false);
  await expect(requireApiAdmin({ userId: "member" })).rejects.toBeInstanceOf(AdminForbiddenError);
});
it("resolves a database session cookie, and refuses a dead one even beside an Auth.js session", async () => {
  vi.mocked(cookies).mockResolvedValue({ get: () => ({ value: "token" }) } as never);
  auth.mockResolvedValue({ user: { id: "jwt-user" } });
  resolveRows.mockResolvedValue([
    {
      userId: "db-user",
      sessionVersion: 3,
      userSessionVersion: 3,
      keepSignedIn: false,
      mfaEnrollmentRequired: false,
      expiresAt: new Date(Date.now() + 60_000),
    },
  ]);
  await expect(requireApiUser()).resolves.toStrictEqual({ userId: "db-user", sessionVersion: 3 });
  resolveRows.mockResolvedValue([]);
  await expect(requireApiUser()).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
});
