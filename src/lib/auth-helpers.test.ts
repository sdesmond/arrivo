// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, db } = vi.hoisted(() => ({
  auth: vi.fn(),
  db: { select: vi.fn() },
}));

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/db", () => ({ db }));
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
const mockNotFound = vi.mocked(notFound);
mockNotFound.mockImplementation(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mocked(redirect).mockImplementation(() => {
  throw new Error("NEXT_REDIRECT");
});

import { getCurrentUser, requireAdmin, requireUser, requireEnrollmentUser, assertTripAccess } from "./auth-helpers";

function mockCollaboratorRole(role: string | undefined) {
  db.select.mockReturnValue({
    from: vi.fn(() => ({
      where: vi.fn(async () => (role ? [{ role }] : [])),
    })),
  });
}

const TRIP_ID = "123e4567-e89b-12d3-a456-426614174000";

describe("assertTripAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["trip-1", "", "../etc/passwd", "1; drop table trips"])(
    "denies a malformed trip id %j without querying the database",
    async (tripId) => {
      await expect(assertTripAccess(tripId, "user-1", "viewer")).rejects.toThrow("NEXT_NOT_FOUND");
      expect(mockNotFound).toHaveBeenCalled();
      expect(db.select).not.toHaveBeenCalled();
    }
  );

  it("denies a manager-gated action for a user whose role is editor", async () => {
    mockCollaboratorRole("editor");

    await expect(assertTripAccess(TRIP_ID, "user-1", "manager")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("grants a viewer-gated action for a user whose role is manager and resolves that role", async () => {
    mockCollaboratorRole("manager");

    await expect(assertTripAccess(TRIP_ID, "user-1", "viewer")).resolves.toBe("manager");
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("resolves the collaborator's own role, not the minimum requested role", async () => {
    mockCollaboratorRole("editor");

    await expect(assertTripAccess(TRIP_ID, "user-1", "viewer")).resolves.toBe("editor");
  });

  it("resolves the viewer role for a viewer-gated call", async () => {
    mockCollaboratorRole("viewer");

    await expect(assertTripAccess(TRIP_ID, "user-1")).resolves.toBe("viewer");
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("denies an editor-gated action for a user whose role is viewer", async () => {
    mockCollaboratorRole("viewer");

    await expect(assertTripAccess(TRIP_ID, "user-1", "editor")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("denies a manager-gated action for a user whose role is viewer", async () => {
    mockCollaboratorRole("viewer");

    await expect(assertTripAccess(TRIP_ID, "user-1", "manager")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("denies access for a user with an invalid legacy owner role", async () => {
    mockCollaboratorRole("owner");

    await expect(assertTripAccess(TRIP_ID, "user-1", "viewer")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("does not grant private trip access through app admin authority", async () => {
    auth.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    mockCollaboratorRole(undefined);
    await expect(assertTripAccess(TRIP_ID, "admin-1")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("requireAdmin", () => {
  beforeEach(() => vi.clearAllMocks());
  it("returns authenticated admin using DB role", async () => {
    auth.mockResolvedValue({ user: { id: "user-1", role: "member" } });
    mockCollaboratorRole("admin");
    expect(await requireAdmin()).toEqual({ id: "user-1", role: "member" });
  });
  it.each(["member", undefined])("denies stale admin sessions with DB role %s", async (role) => {
    auth.mockResolvedValue({ user: { id: "user-1", role: "admin" } });
    mockCollaboratorRole(role);
    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("redirects unauthenticated requests before reading DB", async () => {
    auth.mockResolvedValue(null);
    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT");
    expect(db.select).not.toHaveBeenCalled();
  });
});

describe("enrollment-only sessions", () => {
  it("denies private access but admits enrollment", async () => {
    const user = { id: "restricted", mfaEnrollmentRequired: true };
    auth.mockResolvedValue({ user });
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/mfa-enrollment");
    await expect(requireEnrollmentUser()).resolves.toEqual(user);
  });
});

it("propagates unexpected access lookup failures", async () => {
  db.select.mockImplementationOnce(() => {
    throw new Error("database unavailable");
  });
  await expect(assertTripAccess(TRIP_ID, "user-1")).rejects.toThrow("database unavailable");
});

it("reads the signed-in user from the one session resolver", async () => {
  auth.mockResolvedValue({ user: { id: "jwt-user" } });
  await expect(getCurrentUser()).resolves.toEqual({ id: "jwt-user" });
  vi.mocked(cookies).mockResolvedValueOnce({ get: () => ({ value: "dead-token" }) } as never);
  db.select.mockImplementationOnce(() => {
    throw new Error("no such session");
  });
  await expect(getCurrentUser()).resolves.toBeNull();
});
