import { vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { collaborators, documents, idempotencyKeys, invitations, trips, users } from "@/db/schema";
import { CollaboratorRole, UserRole } from "@/data/types";
import type { AccountDeletionDatabase } from "@/lib/account-deletion-core";
import { recordTripCascade, selectTripCascade } from "@/lib/services/trip-cascade";

// Shared by the own-account and admin deletion tests: an in-memory transaction that logs locks and writes in order.
export const dialect = new PgDialect();
export const ME = "user-1";

export interface Fixture {
  deleter?: {
    username?: string;
    role: string;
    passwordHash: string | null;
    sessionVersion?: number;
    image?: string | null;
  };
  peerAdmin?: boolean;
  appMissing?: boolean;
  userMissing?: boolean;
  accountRowMissing?: boolean;
  ownedTrips?: { id: string; name: string; coverImageUrl: string | null }[];
  members?: {
    id: string;
    tripId: string;
    userId: string | null;
    name: string;
    role: string;
    addedAt: Date | null;
  }[];
  tripDocuments?: { url: string | null }[];
  rescindedInvitations?: { inviteeId: string; tripId: string }[];
  departedMemberships?: { tripId: string }[];
  /** Admin flow: rows the user lookup returns (actor and target). */
  accounts?: {
    id: string;
    username: string;
    role: string;
    passwordHash: string | null;
    sessionVersion: number;
    image?: string | null;
  }[];
  /** Admin flow: successive member reads; the last one repeats. */
  memberReads?: NonNullable<Fixture["members"]>[];
  missingUserIds?: string[];
  failWith?: unknown;
  missingTrip?: boolean;
  tripLockError?: Error;
}

export interface Write {
  op: "update" | "delete";
  table: unknown;
  set?: unknown;
  condition?: SQL;
}

export const tableNames = new Map<unknown, string>([
  [users, "users"],
  [trips, "trips"],
  [collaborators, "collaborators"],
  [invitations, "invitations"],
  [documents, "documents"],
  [idempotencyKeys, "idempotency_keys"],
]);

// Records lock queries and writes in one ordered log so tests can assert order and that refusals wrote nothing.
export function createDatabase(fixture: Fixture = {}) {
  const events: string[] = [];
  const writes: Write[] = [];
  const lockedUsers: string[] = [];
  const lockedTrips: string[] = [];
  const statementTimeouts: string[] = [];
  let memberReadCount = 0;
  const selectResults = new Map<unknown, unknown[]>([
    [
      users,
      fixture.accountRowMissing
        ? []
        : (fixture.accounts ?? [
            {
              username: "me",
              sessionVersion: 0,
              ...(fixture.deleter ?? { role: UserRole.Member, passwordHash: "hash" }),
            },
          ]),
    ],
    [trips, fixture.ownedTrips ?? []],
    [collaborators, fixture.members ?? []],
  ]);
  // The helper that finds each deleted trip's rows is covered in trip-cascade.test.ts; give the first trip the files.
  let cascadeReads = 0;
  vi.mocked(selectTripCascade).mockReset();
  vi.mocked(recordTripCascade).mockReset();
  vi.mocked(selectTripCascade).mockImplementation((async (_transaction: unknown, tripId: string) => ({
    files:
      cascadeReads++ === 0
        ? (fixture.tripDocuments ?? []).map((file, index) => ({ id: `document-${index}`, ...file }))
        : [],
    removed: { day: [{ id: `${tripId}-day` }] },
  })) as never);
  const returningResults = new Map<unknown, unknown[]>([
    [invitations, fixture.rescindedInvitations ?? []],
    [collaborators, fixture.departedMemberships ?? []],
  ]);

  function recordWrite(write: Write) {
    events.push(`${write.op}:${tableNames.get(write.table)}`);
    writes.push(write);
    return Object.assign(Promise.resolve(undefined), {
      returning: async () => returningResults.get(write.table) ?? [],
    });
  }

  const transaction = {
    execute: async (query: SQL) => {
      const { sql: text, params } = dialect.sqlToQuery(query);
      if (text.includes("app_state")) {
        events.push("lock:app");
        return fixture.appMissing ? [] : [{ id: true }];
      }
      if (text.includes("for update")) {
        const target = text.includes('"trips"') ? "trip" : "user";
        events.push(`lock:${target}`);
        if (target === "trip" && fixture.tripLockError) throw fixture.tripLockError;
        if (target === "trip" && fixture.missingTrip) return [];
        (target === "trip" ? lockedTrips : lockedUsers).push(String(params[0]));
        if (target === "user" && (fixture.userMissing || fixture.missingUserIds?.includes(String(params[0]))))
          return [];
        return [{ id: params[0] }];
      }
      if (text.includes("statement_timeout")) statementTimeouts.push(String(params[0]));
      events.push("guard");
      return fixture.peerAdmin ? [{ id: "peer" }] : [];
    },
    select: () => ({
      from: (table: unknown) => ({
        where: async () => {
          if (table === collaborators && fixture.memberReads) {
            return fixture.memberReads[Math.min(memberReadCount++, fixture.memberReads.length - 1)];
          }
          return selectResults.get(table) ?? [];
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (set: unknown) => ({ where: () => recordWrite({ op: "update", table, set }) }),
    }),
    delete: (table: unknown) => ({
      where: (condition: SQL) => recordWrite({ op: "delete", table, condition }),
    }),
  };

  let transactions = 0;
  const database = {
    transaction: async (run: (tx: typeof transaction) => Promise<unknown>) => {
      transactions++;
      if (fixture.failWith) throw fixture.failWith;
      return run(transaction);
    },
  } as unknown as AccountDeletionDatabase;

  return {
    database,
    events,
    writes,
    lockedUsers,
    lockedTrips,
    statementTimeouts,
    transactionCount: () => transactions,
  };
}

export const SOLO_TRIP = { id: "trip-solo", name: "Weekend in Porto", coverImageUrl: "/api/storage/covers/porto.jpg" };
export const SHARED_TRIP = { id: "trip-shared", name: "Lisbon Escape", coverImageUrl: null };
export const SHARED_TRIP_MEMBERS = [
  {
    id: "collab-me",
    tripId: SHARED_TRIP.id,
    userId: ME,
    name: "Me",
    role: CollaboratorRole.Manager,
    addedAt: new Date("2026-01-01T00:00:00.000Z"),
  },
  {
    id: "collab-bo",
    tripId: SHARED_TRIP.id,
    userId: "00000000-0000-4000-8000-000000000003",
    name: "Bo",
    role: CollaboratorRole.Editor,
    addedAt: new Date("2026-02-01T00:00:00.000Z"),
  },
  {
    id: "collab-ada",
    tripId: SHARED_TRIP.id,
    userId: "00000000-0000-4000-8000-000000000002",
    name: "Ada",
    role: CollaboratorRole.Viewer,
    addedAt: new Date("2026-03-01T00:00:00.000Z"),
  },
];

export const adminDeleter = { role: UserRole.Admin, passwordHash: "hash" };
