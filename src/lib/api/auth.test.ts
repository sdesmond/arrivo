import { expect, it, vi } from "vitest";
const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/auth", () => ({ auth }));
import { requireApiUser } from "./auth";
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
