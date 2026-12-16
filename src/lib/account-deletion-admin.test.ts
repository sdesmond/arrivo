// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collaborators, trips } from "@/db/schema";
import { AdminDeletionFailure, CollaboratorRole, UserRole } from "@/data/types";
import type { AdminDeletionPreview } from "@/data/types";
import { deleteAccountAsAdmin, pickSuccessor, previewAccountDeletionAsAdmin } from "./account-deletion-admin";
import { deleteOwnAccount } from "./account-deletion";
import { runWithRequestDeadline } from "@/lib/request-deadline";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import {
  ME,
  SOLO_TRIP,
  SHARED_TRIP,
  SHARED_TRIP_MEMBERS,
  createDatabase,
  type Fixture,
} from "../../tests/support/account-deletion-database";

const cascadeMocks = vi.hoisted(() => ({ selectTripCascade: vi.fn(), recordTripCascade: vi.fn() }));
vi.mock("@/lib/services/trip-cascade", () => cascadeMocks);

const uuid = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, "0")}`;
const ADMIN_ID = uuid("a1");
const TARGET_ID = uuid("b1");
const BO_ID = uuid("c1");
const ADA_ID = uuid("c2");
const CY_ID = uuid("c3");
const ACTOR = { id: ADMIN_ID, sessionVersion: 3 };
const FINGERPRINT_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const adminAccount = {
  id: ADMIN_ID,
  username: "root",
  role: UserRole.Admin,
  passwordHash: "hash",
  sessionVersion: 3,
};
const completedTarget = {
  id: TARGET_ID,
  username: "traveler",
  role: UserRole.Member,
  passwordHash: "hash",
  sessionVersion: 1,
};
const pendingTarget = { ...completedTarget, passwordHash: null };

function member(userId: string | null, role: string, addedAt: string | null, tripId = SHARED_TRIP.id) {
  return {
    id: `collab-${userId ?? "seat"}-${tripId}`,
    tripId,
    userId,
    name: userId ?? "Empty seat",
    role,
    addedAt: addedAt ? new Date(addedAt) : null,
  };
}
const targetSeat = member(TARGET_ID, CollaboratorRole.Manager, "2026-01-01T00:00:00.000Z");

function adminFixture(overrides: Partial<Fixture> = {}): Fixture {
  return {
    accounts: [adminAccount, completedTarget],
    peerAdmin: true,
    ownedTrips: [SHARED_TRIP],
    members: [targetSeat, member(BO_ID, CollaboratorRole.Editor, "2026-02-01T00:00:00.000Z")],
    ...overrides,
  };
}

async function previewOf(fixture: Fixture, target = TARGET_ID): Promise<AdminDeletionPreview> {
  const { database } = createDatabase(fixture);
  const result = await previewAccountDeletionAsAdmin(database, ACTOR, target);
  if (!result.ok) throw new Error(`preview refused: ${result.reason}`);
  return result.preview;
}

function withAuthSecret() {
  beforeEach(() => {
    process.env.AUTH_SECRET = "test-secret";
  });
  afterEach(() => {
    delete process.env.AUTH_SECRET;
  });
}

describe("pickSuccessor", () => {
  const manager = (userId: string, addedAt: string | null) => member(userId, CollaboratorRole.Manager, addedAt);
  const editor = (userId: string, addedAt: string | null) => member(userId, CollaboratorRole.Editor, addedAt);

  it.each([
    [
      "a manager over an earlier editor",
      [editor(BO_ID, "2026-01-01T00:00:00.000Z"), manager(ADA_ID, "2026-05-01T00:00:00.000Z")],
      ADA_ID,
    ],
    [
      "the earliest added within a tier",
      [editor(ADA_ID, "2026-03-01T00:00:00.000Z"), editor(BO_ID, "2026-02-01T00:00:00.000Z")],
      BO_ID,
    ],
    [
      "the lower user ID on identical timestamps",
      [manager(ADA_ID, "2026-02-01T00:00:00.000Z"), manager(BO_ID, "2026-02-01T00:00:00.000Z")],
      BO_ID,
    ],
    ["a dated member over an undated one", [manager(BO_ID, null), manager(ADA_ID, "2026-02-01T00:00:00.000Z")], ADA_ID],
  ])("picks %s", (_label, members, expected) => {
    expect(pickSuccessor(members, TARGET_ID)).toBe(expected);
  });

  it("ignores the departing user, viewers and seats without an account", () => {
    const members = [
      manager(TARGET_ID, "2026-01-01T00:00:00.000Z"),
      member(BO_ID, CollaboratorRole.Viewer, "2026-01-02T00:00:00.000Z"),
      member(null, CollaboratorRole.Manager, "2026-01-03T00:00:00.000Z"),
    ];
    expect(pickSuccessor(members, TARGET_ID)).toBeNull();
  });
});

describe("previewAccountDeletionAsAdmin", () => {
  withAuthSecret();

  it("reports aggregate counts and an opaque fingerprint, writing nothing", async () => {
    const { database, writes } = createDatabase(adminFixture({ ownedTrips: [SHARED_TRIP, SOLO_TRIP] }));

    const result = await previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID);

    expect(result).toEqual({
      ok: true,
      preview: {
        userId: TARGET_ID,
        username: "traveler",
        setupComplete: true,
        transferredTripCount: 1,
        deletedTripCount: 1,
        fingerprint: expect.stringMatching(FINGERPRINT_PATTERN),
      },
    });
    expect(writes).toEqual([]);
    const serialized = JSON.stringify(result);
    for (const privateValue of [SHARED_TRIP.id, SHARED_TRIP.name, SOLO_TRIP.name, BO_ID]) {
      expect(serialized).not.toContain(privateValue);
    }
  });

  it("is stable for the same outcomes and bound to the target", async () => {
    const first = await previewOf(adminFixture());
    const second = await previewOf(adminFixture());
    const otherTarget = await previewOf(
      adminFixture({ accounts: [adminAccount, { ...completedTarget, id: CY_ID }], members: [] }),
      CY_ID
    );

    expect(second.fingerprint).toBe(first.fingerprint);
    expect(otherTarget.fingerprint).not.toBe(first.fingerprint);
  });

  it("changes when the successor changes even though the counts do not", async () => {
    const withBo = await previewOf(adminFixture());
    const withAda = await previewOf(
      adminFixture({ members: [targetSeat, member(ADA_ID, CollaboratorRole.Manager, "2026-02-01T00:00:00.000Z")] })
    );

    expect(withAda.transferredTripCount).toBe(withBo.transferredTripCount);
    expect(withAda.fingerprint).not.toBe(withBo.fingerprint);
  });

  it("changes with the secret so a client cannot recompute it", async () => {
    const first = await previewOf(adminFixture());
    process.env.AUTH_SECRET = "another-secret";
    const second = await previewOf(adminFixture());

    expect(second.fingerprint).not.toBe(first.fingerprint);
  });

  it("deletes viewers-only trips and previews a pending account the same way", async () => {
    const viewersOnly = [targetSeat, member(BO_ID, CollaboratorRole.Viewer, "2026-02-01T00:00:00.000Z")];

    const preview = await previewOf(adminFixture({ accounts: [adminAccount, pendingTarget], members: viewersOnly }));

    expect(preview).toMatchObject({ setupComplete: false, transferredTripCount: 0, deletedTripCount: 1 });
  });

  it.each([
    ["not an admin", { ...adminAccount, role: UserRole.Member }],
    ["unfinished", { ...adminAccount, passwordHash: null }],
    ["revoked", { ...adminAccount, sessionVersion: 4 }],
  ])("refuses an actor who is %s", async (_label, actorRow) => {
    const { database } = createDatabase(adminFixture({ accounts: [actorRow, completedTarget] }));

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.Forbidden,
    });
  });

  it("refuses without querying when an ID is not a UUID or the session has no version", async () => {
    const { database, events } = createDatabase(adminFixture());

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, "not-a-uuid")).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.Changed,
    });
    await expect(
      previewAccountDeletionAsAdmin(database, { id: "nope", sessionVersion: 3 }, TARGET_ID)
    ).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.Forbidden,
    });
    await expect(
      previewAccountDeletionAsAdmin(database, { id: ADMIN_ID, sessionVersion: undefined }, TARGET_ID)
    ).resolves.toEqual({ ok: false, reason: AdminDeletionFailure.Forbidden });
    expect(events).toEqual([]);
  });

  it.each([
    ["has no row", { accounts: [adminAccount] }],
    ["could not be locked", { missingUserIds: [TARGET_ID] }],
  ])("reports a target that %s as changed, without a preview", async (_label, override) => {
    const { database } = createDatabase(adminFixture(override));

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.Changed,
    });
  });

  it("refuses when the app singleton is missing", async () => {
    const { database } = createDatabase(adminFixture({ appMissing: true }));

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.AppUnavailable,
    });
  });

  it("refuses the last completed admin as a target before locking any trip", async () => {
    const { database, lockedTrips } = createDatabase(
      adminFixture({ accounts: [adminAccount, { ...completedTarget, role: UserRole.Admin }], peerAdmin: false })
    );

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.LastAdmin,
    });
    expect(lockedTrips).toEqual([]);
  });

  it("skips the last-admin guard for a pending admin", async () => {
    const { database } = createDatabase(
      adminFixture({ accounts: [adminAccount, { ...pendingTarget, role: UserRole.Admin }], peerAdmin: false })
    );

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).resolves.toMatchObject({ ok: true });
  });

  it.each(["40P01", "40001"])("maps %s to retry", async (code) => {
    const { database } = createDatabase({ failWith: Object.assign(new Error("lost"), { cause: { code } }) });

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.Retry,
    });
  });

  it("rethrows other failures", async () => {
    const { database } = createDatabase({ failWith: new Error("db down") });

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).rejects.toThrow("db down");
  });

  it("throws when AUTH_SECRET is not configured", async () => {
    delete process.env.AUTH_SECRET;
    const { database } = createDatabase(adminFixture());

    await expect(previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)).rejects.toThrow(/AUTH_SECRET/);
  });
});

describe("previewAccountDeletionAsAdmin deadline", () => {
  withAuthSecret();

  it("caps statements at the time left, as a commit does", async () => {
    const { database, events, statementTimeouts, writes } = createDatabase(adminFixture());

    const result = await runWithRequestDeadline(60_000, () =>
      previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID)
    );

    expect(result).toMatchObject({ ok: true });
    expect(events.slice(0, 2)).toEqual(["guard", "lock:app"]);
    expect(statementTimeouts).toHaveLength(1);
    expect(Number.parseInt(statementTimeouts[0], 10)).toBeLessThanOrEqual(60_000);
    expect(writes).toEqual([]);
  });

  it("throws the deadline before any lock when the budget is already spent", async () => {
    const { database, events } = createDatabase(adminFixture());

    await expect(
      runWithRequestDeadline(0, () => previewAccountDeletionAsAdmin(database, ACTOR, TARGET_ID))
    ).rejects.toBeInstanceOf(RequestDeadlineError);
    expect(events).toEqual([]);
  });
});

describe("deleteAccountAsAdmin", () => {
  withAuthSecret();

  it("locks the singleton, users in ID order, then trips in ID order, before any write", async () => {
    const fixture = adminFixture({
      ownedTrips: [
        { id: "trip-b", name: "B", coverImageUrl: null },
        { id: "trip-a", name: "A", coverImageUrl: null },
      ],
      members: [
        member(CY_ID, CollaboratorRole.Editor, "2026-02-01T00:00:00.000Z", "trip-a"),
        member(BO_ID, CollaboratorRole.Editor, "2026-02-01T00:00:00.000Z", "trip-b"),
      ],
    });
    const { fingerprint } = await previewOf(fixture);
    const { database, events, lockedUsers, lockedTrips } = createDatabase(fixture);

    await expect(deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint)).resolves.toMatchObject({ ok: true });

    expect(lockedUsers).toEqual([ADMIN_ID, TARGET_ID, BO_ID, CY_ID]);
    expect(lockedTrips).toEqual(["trip-a", "trip-b"]);
    const firstWrite = events.findIndex((event) => event.startsWith("update:") || event.startsWith("delete:"));
    expect(events.indexOf("lock:app")).toBe(0);
    expect(events.indexOf("lock:user")).toBeLessThan(events.indexOf("lock:trip"));
    expect(events.lastIndexOf("lock:trip")).toBeLessThan(firstWrite);
  });

  it("throws the deadline without taking a lock when the request deadline has already passed", async () => {
    const fixture = adminFixture();
    const { fingerprint } = await previewOf(fixture);
    const { database, events, writes } = createDatabase(fixture);

    await expect(
      runWithRequestDeadline(0, () => deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint))
    ).rejects.toBeInstanceOf(RequestDeadlineError);
    expect(events).toEqual([]);
    expect(writes).toEqual([]);
  });

  it("caps each statement at the time left before the first lock", async () => {
    const fixture = adminFixture();
    const { fingerprint } = await previewOf(fixture);
    const { database, events } = createDatabase(fixture);

    await expect(
      runWithRequestDeadline(60_000, () => deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint))
    ).resolves.toMatchObject({ ok: true });
    expect(events.slice(0, 2)).toEqual(["guard", "lock:app"]);
  });

  it("sets statement_timeout to the time left, never more than the request budget", async () => {
    const fixture = adminFixture();
    const { fingerprint } = await previewOf(fixture);
    const { database, statementTimeouts } = createDatabase(fixture);

    await runWithRequestDeadline(60_000, () => deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint));

    expect(statementTimeouts).toHaveLength(1);
    expect(statementTimeouts[0]).toMatch(/^\d+ms$/);
    const milliseconds = Number.parseInt(statementTimeouts[0], 10);
    expect(milliseconds).toBeGreaterThan(0);
    expect(milliseconds).toBeLessThanOrEqual(60_000);
  });

  it("rolls back instead of committing when the budget expires after the writes", async () => {
    const fixture = adminFixture({
      members: [targetSeat, member(BO_ID, CollaboratorRole.Viewer, "2026-02-01T00:00:00.000Z")],
    });
    const { fingerprint } = await previewOf(fixture);
    const { database, writes, transactionCount } = createDatabase(fixture);
    const clock = vi.spyOn(performance, "now").mockReturnValue(1_000);
    // The trip delete runs inside the transaction; the clock jumps past the 1 s budget while it does.
    cascadeMocks.recordTripCascade.mockImplementation(async () => {
      clock.mockReturnValue(5_000);
    });

    try {
      await expect(
        runWithRequestDeadline(1_000, () => deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint))
      ).rejects.toBeInstanceOf(RequestDeadlineError);
    } finally {
      clock.mockRestore();
    }
    // The writes were issued, so the throw is what rolls them back; it is not retried as a lock conflict.
    expect(writes.length).toBeGreaterThan(0);
    expect(transactionCount()).toBe(1);
  });

  it("answers the deadline, not a retry, when a lock wait outlasts it, and makes no further attempt", async () => {
    const fixture = adminFixture({
      tripLockError: new Error("Statement canceled.", { cause: { code: "57014" } }),
    });
    const { database, writes, transactionCount } = createDatabase(fixture);

    await expect(
      runWithRequestDeadline(1_000, () => deleteAccountAsAdmin(database, ACTOR, TARGET_ID, "fingerprint"))
    ).rejects.toBeInstanceOf(RequestDeadlineError);
    expect(transactionCount()).toBe(1);
    expect(writes).toEqual([]);
  });

  it("transfers to the successor as sole creator and manager, then removes the account", async () => {
    const fixture = adminFixture({
      members: [
        targetSeat,
        member(BO_ID, CollaboratorRole.Editor, "2026-01-02T00:00:00.000Z"),
        member(ADA_ID, CollaboratorRole.Manager, "2026-03-01T00:00:00.000Z"),
        member(CY_ID, CollaboratorRole.Viewer, "2026-01-03T00:00:00.000Z"),
      ],
      rescindedInvitations: [{ inviteeId: CY_ID, tripId: SHARED_TRIP.id }],
      departedMemberships: [{ tripId: SHARED_TRIP.id }],
    });
    const { fingerprint } = await previewOf(fixture);
    const { database, writes, events } = createDatabase(fixture);

    const result = await deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint);

    expect(result).toEqual({
      ok: true,
      setupComplete: true,
      actor: { id: ADMIN_ID, username: "root" },
      summary: {
        rescindedInvitations: [{ inviteeId: CY_ID, tripId: SHARED_TRIP.id }],
        transferredTrips: [[SHARED_TRIP.id, ADA_ID]],
        deletedTripIds: [],
        deletedTripMembers: [],
        remainingTripIds: [SHARED_TRIP.id],
        storageUrls: [],
        account: { id: TARGET_ID, username: "traveler" },
      },
    });
    const creatorWrites = writes.filter(
      (write) => write.table === collaborators && write.set && "isCreator" in (write.set as object)
    );
    expect(creatorWrites.map((write) => write.set)).toEqual([
      { isCreator: false },
      { role: CollaboratorRole.Manager, isCreator: true },
    ]);
    expect(writes).toContainEqual({ op: "update", table: trips, set: { ownerId: ADA_ID } });
    expect(events.indexOf("update:invitations")).toBeLessThan(events.indexOf("update:trips"));
    expect(events.slice(-3)).toEqual(["delete:collaborators", "delete:idempotency_keys", "delete:users"]);
  });

  it("deletes a trip whose other members cannot take over and reports its files and members", async () => {
    const fixture = adminFixture({
      members: [
        targetSeat,
        member(BO_ID, CollaboratorRole.Viewer, "2026-02-01T00:00:00.000Z"),
        member(null, CollaboratorRole.Editor, null),
      ],
      tripDocuments: [{ url: "/api/storage/docs/a.pdf" }],
      ownedTrips: [{ ...SHARED_TRIP, coverImageUrl: "/api/storage/covers/c.jpg" }],
    });
    const { fingerprint } = await previewOf(fixture);
    const { database, writes } = createDatabase(fixture);

    const result = await deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint);

    expect(result).toMatchObject({
      ok: true,
      summary: {
        transferredTrips: [],
        deletedTripIds: [SHARED_TRIP.id],
        deletedTripMembers: [{ tripId: SHARED_TRIP.id, userId: BO_ID }],
        storageUrls: ["/api/storage/docs/a.pdf", "/api/storage/covers/c.jpg"],
      },
    });
    expect(writes.some((write) => write.op === "delete" && write.table === trips)).toBe(true);
    // Admin deletion shares the removal, so its trips leave deletion records under the deleted account too.
    expect(cascadeMocks.recordTripCascade).toHaveBeenCalledWith(
      expect.anything(),
      SHARED_TRIP.id,
      expect.anything(),
      TARGET_ID
    );
  });

  it("deletes a pending account through the same flow", async () => {
    const fixture = adminFixture({ accounts: [adminAccount, pendingTarget], ownedTrips: [], members: [] });
    const { fingerprint } = await previewOf(fixture);
    const { database, events } = createDatabase(fixture);

    await expect(deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint)).resolves.toMatchObject({
      ok: true,
      setupComplete: false,
    });
    expect(events.at(-1)).toBe("delete:users");
  });

  it("lets an admin delete themselves under the automatic policy when another admin remains", async () => {
    const fixture = adminFixture({ accounts: [adminAccount], ownedTrips: [], members: [] });
    const { fingerprint } = await previewOf(fixture, ADMIN_ID);
    const { database } = createDatabase(fixture);

    await expect(deleteAccountAsAdmin(database, ACTOR, ADMIN_ID, fingerprint)).resolves.toMatchObject({
      ok: true,
      summary: { account: { id: ADMIN_ID } },
    });
  });

  it("refuses a stale or forged fingerprint with a fresh preview and writes nothing", async () => {
    const reviewed = await previewOf(adminFixture());
    const moved = adminFixture({
      members: [targetSeat, member(ADA_ID, CollaboratorRole.Manager, "2026-02-01T00:00:00.000Z")],
    });
    const current = await previewOf(moved);

    for (const submitted of [reviewed.fingerprint, "forged", ""]) {
      const { database, writes } = createDatabase(moved);
      await expect(deleteAccountAsAdmin(database, ACTOR, TARGET_ID, submitted)).resolves.toEqual({
        ok: false,
        reason: AdminDeletionFailure.Changed,
        preview: current,
      });
      expect(writes).toEqual([]);
    }
  });

  it.each([
    ["the actor lost admin", { accounts: [{ ...adminAccount, role: UserRole.Member }, completedTarget] }, "forbidden"],
    ["the session was revoked", { accounts: [{ ...adminAccount, sessionVersion: 9 }, completedTarget] }, "forbidden"],
    ["the target vanished", { accounts: [adminAccount] }, "changed"],
    [
      "the target became the last admin",
      { accounts: [adminAccount, { ...completedTarget, role: UserRole.Admin }], peerAdmin: false },
      "last-admin",
    ],
  ])("refuses without writes when %s", async (_label, override, reason) => {
    const fixture = adminFixture();
    const { fingerprint } = await previewOf(fixture);
    const { database, writes } = createDatabase({ ...fixture, ...override });

    await expect(deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint)).resolves.toEqual({
      ok: false,
      reason,
    });
    expect(writes).toEqual([]);
  });

  it("retries in a new transaction when a member outside the locked set appears", async () => {
    const fixture = adminFixture();
    const { fingerprint } = await previewOf(fixture);
    const joined = [...fixture.members!, member(CY_ID, CollaboratorRole.Manager, "2026-01-02T00:00:00.000Z")];
    const { database, writes, transactionCount, lockedUsers } = createDatabase({
      ...fixture,
      memberReads: [fixture.members!, joined, joined, joined],
    });

    const result = await deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint);

    // The joiner outranks the reviewed successor, so the old confirmation no longer holds.
    expect(result).toMatchObject({ ok: false, reason: AdminDeletionFailure.Changed });
    expect(transactionCount()).toBe(2);
    expect(lockedUsers).toContain(CY_ID);
    expect(writes).toEqual([]);
  });

  it("gives up with retry when the locked set keeps changing", async () => {
    const fixture = adminFixture();
    const { fingerprint } = await previewOf(fixture);
    const reads = [BO_ID, ADA_ID, CY_ID].flatMap((userId) => [
      [targetSeat],
      [targetSeat, member(userId, CollaboratorRole.Editor, "2026-02-01T00:00:00.000Z")],
    ]);
    const { database, writes, transactionCount } = createDatabase({ ...fixture, memberReads: reads });

    await expect(deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint)).resolves.toEqual({
      ok: false,
      reason: AdminDeletionFailure.Retry,
    });
    expect(transactionCount()).toBe(3);
    expect(writes).toEqual([]);
  });
});

describe("account deletion — profile photo cleanup", () => {
  const AVATAR_URL = "/api/storage/user-avatars/user-1/photo.webp";

  beforeEach(() => {
    process.env.AUTH_SECRET = "test-secret";
  });
  afterEach(() => {
    delete process.env.AUTH_SECRET;
  });

  it("reports the user's own avatar for file cleanup after self-delete", async () => {
    const { database } = createDatabase({
      deleter: { role: UserRole.Member, passwordHash: "hash", image: AVATAR_URL },
      ownedTrips: [SOLO_TRIP],
      members: [{ ...SHARED_TRIP_MEMBERS[0], tripId: SOLO_TRIP.id }],
    });

    const result = await deleteOwnAccount(database, ME, [], 0);

    expect(result).toMatchObject({
      ok: true,
      summary: { storageUrls: [SOLO_TRIP.coverImageUrl, AVATAR_URL] },
    });
  });

  it("omits the avatar when the user has none", async () => {
    const { database } = createDatabase({ deleter: { role: UserRole.Member, passwordHash: "hash", image: null } });

    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toMatchObject({
      ok: true,
      summary: { storageUrls: [] },
    });
  });

  it("reports the deleted account's avatar after admin deletion", async () => {
    const fixture = adminFixture({
      accounts: [adminAccount, { ...completedTarget, image: AVATAR_URL }],
      ownedTrips: [],
      members: [],
    });
    const { fingerprint } = await previewOf(fixture);
    const { database } = createDatabase(fixture);

    await expect(deleteAccountAsAdmin(database, ACTOR, TARGET_ID, fingerprint)).resolves.toMatchObject({
      ok: true,
      summary: { storageUrls: [AVATAR_URL] },
    });
  });
});
