// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { collaborators, idempotencyKeys, trips } from "@/db/schema";
import { AccountDeletionFailure, CollaboratorRole, TripDeletionAction, UserRole } from "@/data/types";
import type { TripDeletionChoice } from "@/data/types";
import { runWithRequestDeadline } from "@/lib/request-deadline";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import { deleteOwnAccount } from "./account-deletion";
import type { AccountDeletionDatabase } from "./account-deletion-core";
import {
  ME,
  SOLO_TRIP,
  SHARED_TRIP,
  SHARED_TRIP_MEMBERS,
  adminDeleter,
  createDatabase,
  dialect,
} from "../../tests/support/account-deletion-database";

const cascadeMocks = vi.hoisted(() => ({ selectTripCascade: vi.fn(), recordTripCascade: vi.fn() }));
vi.mock("@/lib/services/trip-cascade", () => cascadeMocks);

describe("deleteOwnAccount — lock order and last-admin guard", () => {
  it("aborts deletion when a trip lock wait reaches the request deadline", async () => {
    const { database, events, writes } = createDatabase({
      ownedTrips: [{ id: "trip-1", name: "Trip", coverImageUrl: null }],
      tripLockError: new Error("Statement canceled.", { cause: { code: "57014" } }),
    });

    await expect(runWithRequestDeadline(1_000, () => deleteOwnAccount(database, ME, [], 0))).rejects.toBeInstanceOf(
      RequestDeadlineError
    );
    expect(events).toEqual(["guard", "lock:app", "lock:user", "lock:trip"]);
    expect(writes).toEqual([]);
  });

  it("locks the singleton, then the user, then owned trips, before any write", async () => {
    const { database, events } = createDatabase({ ownedTrips: [SOLO_TRIP, SHARED_TRIP] });

    await deleteOwnAccount(database, ME, [], 0);

    expect(events.slice(0, 4)).toEqual(["lock:app", "lock:user", "lock:trip", "lock:trip"]);
    expect(events.findIndex((event) => event.startsWith("update:") || event.startsWith("delete:"))).toBeGreaterThan(3);
  });

  it("runs the session guard under the app and account locks, before trips are locked or anything is written", async () => {
    const { database, events, writes } = createDatabase({ ownedTrips: [SOLO_TRIP] });
    const guardSession = vi.fn(async () => {
      events.push("session-guard");
      return true;
    });

    await expect(deleteOwnAccount(database, ME, [], 0, guardSession)).resolves.toMatchObject({ ok: true });

    expect(guardSession).toHaveBeenCalledOnce();
    expect(events.slice(0, 3)).toEqual(["lock:app", "lock:user", "session-guard"]);
    expect(events.indexOf("session-guard")).toBeLessThan(events.indexOf("lock:trip"));
    expect(writes.length).toBeGreaterThan(0);
  });

  it("refuses a revoked session as unauthorized and writes nothing", async () => {
    const { database, events, writes } = createDatabase({ ownedTrips: [SOLO_TRIP] });

    await expect(deleteOwnAccount(database, ME, [], 0, async () => false)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Unauthorized,
    });

    expect(events).not.toContain("lock:trip");
    expect(writes).toEqual([]);
  });

  it("lets a member delete without consulting the guard", async () => {
    const { database, events } = createDatabase();

    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toMatchObject({ ok: true });

    expect(events).not.toContain("guard");
    expect(events.slice(0, 2)).toEqual(["lock:app", "lock:user"]);
  });

  it("lets an admin delete when another completed admin remains", async () => {
    const { database, events } = createDatabase({ deleter: adminDeleter, peerAdmin: true });

    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toMatchObject({ ok: true });

    expect(events).toContain("guard");
    expect(events.indexOf("guard")).toBeLessThan(events.indexOf("delete:users"));
  });

  it("refuses the last completed admin and writes nothing", async () => {
    const { database, writes, events } = createDatabase({
      deleter: adminDeleter,
      peerAdmin: false,
      ownedTrips: [SHARED_TRIP],
      members: SHARED_TRIP_MEMBERS,
    });

    await expect(deleteOwnAccount(database, ME, [{ tripId: SHARED_TRIP.id, action: "delete" }], 0)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.LastAdmin,
    });

    expect(writes).toEqual([]);
    expect(events).not.toContain("lock:trip");
  });

  it("skips the guard for an unfinished admin, who is not a completed admin", async () => {
    const { database, events } = createDatabase({ deleter: { role: UserRole.Admin, passwordHash: null } });

    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toMatchObject({ ok: true });

    expect(events).not.toContain("guard");
  });

  it("lowercases the user id before locking and querying", async () => {
    const { database } = createDatabase();

    await expect(deleteOwnAccount(database, "USER-1", [], 0)).resolves.toMatchObject({ ok: true });
  });

  it("throws when the app singleton is missing", async () => {
    const { database, writes } = createDatabase({ appMissing: true });

    await expect(deleteOwnAccount(database, ME, [], 0)).rejects.toThrow("App state not found.");
    expect(writes).toEqual([]);
  });

  it("refuses when the user row is gone", async () => {
    const { database, writes } = createDatabase({ userMissing: true });

    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Unauthorized,
    });
    expect(writes).toEqual([]);
  });

  it("refuses when the locked account cannot be read back", async () => {
    const { database, writes } = createDatabase({ accountRowMissing: true });

    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Unauthorized,
    });
    expect(writes).toEqual([]);
  });

  it("propagates a transaction failure", async () => {
    const failing = {
      transaction: async () => {
        throw new Error("db down");
      },
    } as unknown as AccountDeletionDatabase;

    await expect(deleteOwnAccount(failing, ME, [], 0)).rejects.toThrow("db down");
  });

  it.each(["40P01", "40001"])("answers a retryable %s as a retry, with nothing written", async (code) => {
    const { database, writes } = createDatabase({
      ownedTrips: [SOLO_TRIP],
      tripLockError: new Error("deadlock detected", { cause: { code } }),
    });

    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Retry,
    });
    expect(writes).toEqual([]);
  });
});

describe("deleteOwnAccount — shared trip handoff", () => {
  it("deletes a trip only the user is on and reports its files", async () => {
    const { database, writes } = createDatabase({
      ownedTrips: [SOLO_TRIP],
      members: [{ ...SHARED_TRIP_MEMBERS[0], tripId: SOLO_TRIP.id }],
      tripDocuments: [{ url: "/api/storage/docs/ticket.pdf" }, { url: null }],
    });

    const result = await deleteOwnAccount(database, ME, [], 0);

    expect(result).toEqual({
      ok: true,
      summary: {
        rescindedInvitations: [],
        transferredTrips: [],
        deletedTripIds: [SOLO_TRIP.id],
        deletedTripMembers: [],
        remainingTripIds: [],
        storageUrls: ["/api/storage/docs/ticket.pdf", SOLO_TRIP.coverImageUrl],
        account: { id: ME, username: "me" },
      },
    });
    expect(writes).toContainEqual(expect.objectContaining({ op: "delete", table: trips }));
  });

  it("hands a shared trip to the chosen collaborator as manager and creator", async () => {
    const { database, writes } = createDatabase({
      ownedTrips: [SHARED_TRIP],
      members: SHARED_TRIP_MEMBERS,
      departedMemberships: [{ tripId: SHARED_TRIP.id }],
    });
    const choices: TripDeletionChoice[] = [
      {
        tripId: SHARED_TRIP.id,
        action: TripDeletionAction.Transfer,
        newOwnerUserId: "00000000-0000-4000-8000-000000000002",
      },
    ];

    const result = await deleteOwnAccount(database, ME, choices, 0);

    expect(result).toMatchObject({
      ok: true,
      summary: {
        transferredTrips: [[SHARED_TRIP.id, "00000000-0000-4000-8000-000000000002"]],
        deletedTripIds: [],
        remainingTripIds: [SHARED_TRIP.id],
        storageUrls: [],
      },
    });
    expect(writes).toContainEqual({
      op: "update",
      table: trips,
      set: { ownerId: "00000000-0000-4000-8000-000000000002" },
    });
    expect(writes).toContainEqual({
      op: "update",
      table: collaborators,
      set: { role: CollaboratorRole.Manager, isCreator: true },
    });
    expect(writes.some((write) => write.op === "delete" && write.table === trips)).toBe(false);
  });

  it("deletes a shared trip on purpose and lists the other members to notify", async () => {
    const { database } = createDatabase({
      ownedTrips: [SHARED_TRIP],
      members: SHARED_TRIP_MEMBERS,
      tripDocuments: [{ url: "/api/storage/docs/lisbon.pdf" }],
    });

    const result = await deleteOwnAccount(
      database,
      ME,
      [{ tripId: SHARED_TRIP.id, action: TripDeletionAction.Delete }],
      0
    );

    expect(result).toMatchObject({
      ok: true,
      summary: {
        deletedTripIds: [SHARED_TRIP.id],
        deletedTripMembers: [
          { tripId: SHARED_TRIP.id, userId: "00000000-0000-4000-8000-000000000003" },
          { tripId: SHARED_TRIP.id, userId: "00000000-0000-4000-8000-000000000002" },
        ],
        storageUrls: ["/api/storage/docs/lisbon.pdf"],
      },
    });
  });

  it("cancels pending invitations before ownership moves", async () => {
    const { database, events } = createDatabase({
      ownedTrips: [SHARED_TRIP],
      members: SHARED_TRIP_MEMBERS,
      rescindedInvitations: [{ inviteeId: "user-grace", tripId: SHARED_TRIP.id }],
    });

    const result = await deleteOwnAccount(
      database,
      ME,
      [
        {
          tripId: SHARED_TRIP.id,
          action: TripDeletionAction.Transfer,
          newOwnerUserId: "00000000-0000-4000-8000-000000000003",
        },
      ],
      0
    );

    expect(result).toMatchObject({
      summary: { rescindedInvitations: [{ inviteeId: "user-grace", tripId: SHARED_TRIP.id }] },
    });
    expect(events.indexOf("update:invitations")).toBeGreaterThanOrEqual(0);
    expect(events.indexOf("update:invitations")).toBeLessThan(events.indexOf("update:trips"));
  });

  it("removes the user's replay and deletion records with the account, so none outlive it", async () => {
    const { database, writes } = createDatabase();

    await deleteOwnAccount(database, ME, [], 0);

    const removal = writes.find((write) => write.op === "delete" && write.table === idempotencyKeys);
    const query = dialect.sqlToQuery(removal!.condition!);
    expect(query.sql).toBe('("idempotency_keys"."user_id" = $1 and "idempotency_keys"."key" not like $2)');
    expect(query.params).toEqual([ME, "deleted:%"]);
  });

  it("keeps deletion records so a retried create cannot bring a deleted trip's rows back", async () => {
    const { database, events } = createDatabase({ ownedTrips: [SOLO_TRIP] });

    await deleteOwnAccount(database, ME, [], 0);

    expect(cascadeMocks.selectTripCascade).toHaveBeenCalledWith(expect.anything(), SOLO_TRIP.id);
    expect(cascadeMocks.recordTripCascade).toHaveBeenCalledWith(
      expect.anything(),
      SOLO_TRIP.id,
      expect.objectContaining({ removed: { day: [{ id: `${SOLO_TRIP.id}-day` }] } }),
      ME
    );
    const calls = cascadeMocks.recordTripCascade.mock.invocationCallOrder[0];
    expect(calls).toBeGreaterThan(cascadeMocks.selectTripCascade.mock.invocationCallOrder[0]);
    // Found before the delete removes them, recorded after it, and both before the account's own rows go.
    expect(events.indexOf("delete:trips")).toBeGreaterThanOrEqual(0);
    expect(events.indexOf("delete:users")).toBe(events.length - 1);
  });

  it("records nothing for a trip that is handed to someone else", async () => {
    const { database } = createDatabase({ ownedTrips: [SHARED_TRIP], members: SHARED_TRIP_MEMBERS });

    await deleteOwnAccount(
      database,
      ME,
      [
        {
          tripId: SHARED_TRIP.id,
          action: TripDeletionAction.Transfer,
          newOwnerUserId: "00000000-0000-4000-8000-000000000003",
        },
      ],
      0
    );

    expect(cascadeMocks.selectTripCascade).not.toHaveBeenCalled();
    expect(cascadeMocks.recordTripCascade).not.toHaveBeenCalled();
  });

  it("removes the user's collaborator rows and then the user last", async () => {
    const { database, events } = createDatabase();

    await deleteOwnAccount(database, ME, [], 0);

    expect(events.slice(-3)).toEqual(["delete:collaborators", "delete:idempotency_keys", "delete:users"]);
  });

  it.each([
    ["no decision for a shared trip", []],
    [
      "a transfer to someone not on the trip",
      [
        {
          tripId: SHARED_TRIP.id,
          action: TripDeletionAction.Transfer,
          newOwnerUserId: "00000000-0000-4000-8000-000000000004",
        },
      ],
    ],
  ])("returns stale and writes nothing when the choices have %s", async (_label, choices) => {
    const { database, writes } = createDatabase({ ownedTrips: [SHARED_TRIP], members: SHARED_TRIP_MEMBERS });

    await expect(deleteOwnAccount(database, ME, choices as TripDeletionChoice[], 0)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Stale,
    });

    expect(writes).toEqual([]);
  });
});

describe("deleteOwnAccount locked authority", () => {
  it.each([undefined, 1])("refuses missing or revoked version %s without writes", async (version) => {
    const { database, writes } = createDatabase();
    await expect(deleteOwnAccount(database, ME, [], version)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Unauthorized,
    });
    expect(writes).toEqual([]);
  });
  it.each([
    null,
    [null],
    [{ tripId: SHARED_TRIP.id, action: "transfer", newOwnerUserId: "not-a-uuid" }],
    [{ tripId: SHARED_TRIP.id, action: "guess" }],
    [{ tripId: 12, action: "transfer", newOwnerUserId: "00000000-0000-4000-8000-000000000003" }],
    [{ tripId: "trip-shared", action: "transfer" }],
  ])("refuses malformed choices %j before locking", async (choices) => {
    const { database, events, writes } = createDatabase();
    await expect(deleteOwnAccount(database, ME, choices as unknown as TripDeletionChoice[], 0)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Stale,
    });
    expect(events).toEqual([]);
    expect(writes).toEqual([]);
  });
  it("locks explicit heirs and account before sorted trips", async () => {
    const { database, lockedUsers, lockedTrips } = createDatabase({
      ownedTrips: [SOLO_TRIP, SHARED_TRIP],
      members: SHARED_TRIP_MEMBERS,
    });
    await expect(
      deleteOwnAccount(
        database,
        ME,
        [{ tripId: SHARED_TRIP.id, action: "transfer", newOwnerUserId: "00000000-0000-4000-8000-000000000002" }],
        0
      )
    ).resolves.toMatchObject({ ok: true });
    expect(lockedUsers).toEqual(["00000000-0000-4000-8000-000000000002", ME]);
    expect(lockedTrips).toEqual([SHARED_TRIP.id, SOLO_TRIP.id]);
  });
  it("refuses vanished heir without writes", async () => {
    const { database, writes } = createDatabase({
      missingUserIds: ["00000000-0000-4000-8000-000000000002"],
      ownedTrips: [SHARED_TRIP],
      members: SHARED_TRIP_MEMBERS,
    });
    await expect(
      deleteOwnAccount(
        database,
        ME,
        [{ tripId: SHARED_TRIP.id, action: "transfer", newOwnerUserId: "00000000-0000-4000-8000-000000000002" }],
        0
      )
    ).resolves.toEqual({ ok: false, reason: AccountDeletionFailure.Stale });
    expect(writes).toEqual([]);
  });
  it("propagates unexpected trip lock failures", async () => {
    const { database, writes } = createDatabase({
      ownedTrips: [SOLO_TRIP],
      tripLockError: new Error("trip lock failed"),
    });
    await expect(deleteOwnAccount(database, ME, [], 0)).rejects.toThrow("trip lock failed");
    expect(writes).toEqual([]);
  });
  it("deduplicates heirs chosen for multiple trips", async () => {
    const otherTrip = { ...SHARED_TRIP, id: "trip-other" };
    const { database, lockedUsers } = createDatabase({
      ownedTrips: [SHARED_TRIP, otherTrip],
      members: [...SHARED_TRIP_MEMBERS, ...SHARED_TRIP_MEMBERS.map((row) => ({ ...row, tripId: otherTrip.id }))],
    });
    await expect(
      deleteOwnAccount(
        database,
        ME,
        [SHARED_TRIP, otherTrip].map((trip) => ({
          tripId: trip.id,
          action: TripDeletionAction.Transfer,
          newOwnerUserId: "00000000-0000-4000-8000-000000000002",
        })),
        0
      )
    ).resolves.toMatchObject({ ok: true });
    expect(lockedUsers).toEqual(["00000000-0000-4000-8000-000000000002", ME]);
  });
  it("refuses vanished trip without writes", async () => {
    const { database, writes } = createDatabase({ missingTrip: true, ownedTrips: [SOLO_TRIP] });
    await expect(deleteOwnAccount(database, ME, [], 0)).resolves.toEqual({
      ok: false,
      reason: AccountDeletionFailure.Stale,
    });
    expect(writes).toEqual([]);
  });
});
