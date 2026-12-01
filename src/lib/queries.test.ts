// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, ne } from "drizzle-orm";
import { CollaboratorRole } from "@/data/types";

const { mockAssertTripAccess, mockDbSelect, mockDbTripNoteToType, mockDbTripToType, schemaTokens } = vi.hoisted(() => ({
  mockAssertTripAccess: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbTripNoteToType: vi.fn((tripNote: { id: string; tripId: string; position: number }) => tripNote),
  mockDbTripToType: vi.fn((trip: { id: string; name: string; startDate: string | null; endDate: string | null }) => ({
    id: trip.id,
    name: trip.name,
    startDate: trip.startDate ?? undefined,
    endDate: trip.endDate ?? undefined,
    status: "upcoming" as const,
  })),
  schemaTokens: {
    trips: { id: "trips.id", name: "trips.name", startDate: "trips.startDate", endDate: "trips.endDate" },
    days: { tripId: "days.tripId" },
    events: { tripId: "events.tripId", startAt: "events.startAt", position: "events.position", id: "events.id" },
    documents: {
      tripId: "documents.tripId",
      eventId: "documents.eventId",
      reservationId: "documents.reservationId",
      addedAt: "documents.addedAt",
      id: "documents.id",
    },
    collaborators: {
      tripId: "collaborators.tripId",
      userId: "collaborators.userId",
      role: "collaborators.role",
      id: "collaborators.id",
    },
    invitations: {
      tripId: "invitations.tripId",
      inviteeId: "invitations.inviteeId",
      status: "invitations.status",
      expiresAt: "invitations.expiresAt",
    },
    reservations: { tripId: "reservations.tripId", id: "reservations.id" },
    expenses: { tripId: "expenses.tripId", id: "expenses.id" },
    packingItems: {
      tripId: "packingItems.tripId",
      done: "packingItems.done",
      isLabel: "packingItems.isLabel",
      position: "packingItems.position",
      id: "packingItems.id",
    },
    tripPackingLists: { position: "tripPackingLists.position", id: "tripPackingLists.id" },
    itineraryNotes: { position: "itineraryNotes.position", id: "itineraryNotes.id" },
    notes: { position: "notes.position", id: "notes.id" },
    itineraryChecklists: { position: "itineraryChecklists.position", id: "itineraryChecklists.id" },
    checklistItems: { createdAt: "checklistItems.createdAt", id: "checklistItems.id" },
    users: { id: "users.id", username: "users.username", image: "users.image" },
    userLoyaltyNumbers: {},
    userWishlistDestinations: {},
    userCompanions: {},
    packingTemplates: { id: "templates.id", userId: "templates.userId" },
    packingTemplateItems: { templateId: "items.templateId", position: "items.position" },
  },
}));

// Collaborator and invitation reads join users for usernames. Tests that don't care about the join mock only
// `from().where()`, so a join step the mock leaves out passes straight through to the same chain.
// Likewise, a `where()` mocked as resolving rows directly also accepts a trailing `orderBy()` (rows unchanged), so
// adding a tiebreaker order to a read doesn't force every older fixture to restate its chain.
type MockChain = Record<string, unknown> & { from?: (...args: unknown[]) => Record<string, unknown> };
function withOptionalOrderBy(next: Record<string, unknown>): Record<string, unknown> {
  if (typeof next?.where !== "function") return next;
  const where = next.where as (...args: unknown[]) => unknown;
  return {
    ...next,
    where: (...args: unknown[]) => {
      const result = where(...args);
      if (result instanceof Promise && !("orderBy" in result)) return Object.assign(result, { orderBy: () => result });
      return result;
    },
  };
}
function withPassthroughJoins(chain: MockChain): MockChain {
  if (typeof chain?.from !== "function") return chain;
  const from = chain.from;
  return {
    ...chain,
    from: (...args: unknown[]) => {
      const next = withOptionalOrderBy(from(...args));
      return { leftJoin: () => next, innerJoin: () => next, ...next };
    },
  };
}

vi.mock("@/db", () => ({
  db: {
    select: (...args: unknown[]) => withPassthroughJoins(mockDbSelect(...args)),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  assertTripAccess: mockAssertTripAccess,
}));

vi.mock("server-only", () => ({}));

vi.mock("@/db/schema", () => schemaTokens);

vi.mock("drizzle-orm", () => ({
  and: vi.fn(() => "and"),
  or: vi.fn(() => "or"),
  asc: vi.fn(() => "asc"),
  count: vi.fn(() => "count"),
  eq: vi.fn(() => "eq"),
  getTableColumns: vi.fn(() => ({})),
  inArray: vi.fn(() => "inArray"),
  isNull: vi.fn(() => "isNull"),
  ne: vi.fn(() => "ne"),
  sql: vi.fn(() => "sql"),
}));

vi.mock("@/lib/db-mappers", () => ({
  dbTripToType: mockDbTripToType,
  dbEventToType: vi.fn((event: unknown) => event),
  dbDocToType: vi.fn((doc: unknown) => doc),
  dbCollabToType: vi.fn((collaborator: unknown) => collaborator),
  dbInvitationToType: vi.fn((invitation: unknown) => invitation),
  dbReservationToType: vi.fn((reservation: unknown) => reservation),
  dbExpenseToType: vi.fn((expense: { id: string }) => ({ id: expense.id })),
  dbChecklistToType: vi.fn(),
  dbTripNoteToType: mockDbTripNoteToType,
  dbLoyaltyToType: vi.fn(),
  dbWishlistToType: vi.fn(),
  dbCompanionToType: vi.fn(),
  dbPackingItemToType: vi.fn(),
  dbPackingListToType: vi.fn(),
  dbTemplateToType: vi.fn((row: unknown) => row),
  dbTemplateItemToType: vi.fn((row: unknown) => row),
  isTransitMode: vi.fn((value: string) => value === "driving"),
}));

import { encryptField } from "./field-encryption";
import {
  getTemplateWithItems,
  getContributorsAndInvitations,
  getSharedOwnedTrips,
  getTripDetail,
  getUserById,
  listExpensesForUserInRange,
  listTripsForUser,
} from "./queries";

describe("getContributorsAndInvitations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requires manager access before loading sharing data", async () => {
    mockAssertTripAccess.mockImplementation(async () => {
      expect(mockDbSelect).not.toHaveBeenCalled();
      return CollaboratorRole.Manager;
    });
    mockDbSelect
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) });

    await expect(getContributorsAndInvitations("trip-1", "user-1")).resolves.toEqual({
      collaborators: [],
      currentCollaboratorId: null,
      invitations: [],
    });

    expect(mockAssertTripAccess).toHaveBeenCalledWith("trip-1", "user-1", CollaboratorRole.Manager);
  });

  it("returns the caller collaborator row id beside mapped sharing data", async () => {
    mockAssertTripAccess.mockResolvedValue(CollaboratorRole.Manager);
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            { id: "creator-1", userId: "owner-1" },
            { id: "manager-1", userId: "user-1" },
          ],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) });

    await expect(getContributorsAndInvitations("trip-1", "user-1")).resolves.toMatchObject({
      currentCollaboratorId: "manager-1",
    });
  });

  it("returns a null caller row id when no collaborator row matches", async () => {
    mockAssertTripAccess.mockResolvedValue(CollaboratorRole.Manager);
    mockDbSelect
      .mockReturnValueOnce({ from: () => ({ where: async () => [{ id: "creator-1", userId: "owner-1" }] }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) });

    await expect(getContributorsAndInvitations("trip-1", "missing-user")).resolves.toMatchObject({
      currentCollaboratorId: null,
    });
  });
});

describe("listTripsForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("threads aggregated day totals onto trip list entries for dateless trips", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            orderBy: async () => [
              {
                trip: {
                  id: "trip-1",
                  name: "Flex Trip",
                  startDate: null,
                  endDate: null,
                },
              },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [{ tripId: "trip-1", dayTotal: 3 }],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      });

    const result = await listTripsForUser("user-1", new Date("2026-05-13T12:00:00.000Z"));

    expect(result).toHaveLength(1);
    expect(result[0].trip).toEqual(
      expect.objectContaining({
        id: "trip-1",
        name: "Flex Trip",
        dayTotal: 3,
      })
    );
    expect(result[0].summaryEvents).toEqual([]);
  });

  it("stamps the caller's collaborator role onto the returned trip as accessRole", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            orderBy: async () => [
              {
                trip: {
                  id: "trip-1",
                  name: "Editor's Trip",
                  startDate: null,
                  endDate: null,
                },
                accessRole: "editor",
              },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      });

    const result = await listTripsForUser("user-1", new Date("2026-05-13T12:00:00.000Z"));

    expect(result[0].trip.accessRole).toBe("editor");
    expect(mockDbTripToType).toHaveBeenCalledWith(expect.objectContaining({ id: "trip-1" }), { role: "editor" });
  });

  it("omits budget from a viewer-role trip in the list payload", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            orderBy: async () => [
              {
                trip: {
                  id: "trip-1",
                  name: "Viewer's Trip",
                  startDate: null,
                  endDate: null,
                },
                accessRole: "viewer",
              },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      });

    await listTripsForUser("user-1", new Date("2026-05-13T12:00:00.000Z"));

    expect(mockDbTripToType).toHaveBeenCalledWith(expect.objectContaining({ id: "trip-1" }), { role: "viewer" });
  });

  it("keeps todayEvents current-day only while summaryEvents include future active-trip events", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            orderBy: async () => [
              {
                trip: {
                  id: "trip-1",
                  name: "Lisbon Trip",
                  startDate: "2026-05-13",
                  endDate: "2026-05-20",
                },
              },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [
              { id: "ev-1", tripId: "trip-1", name: "Dinner", startAt: "2026-05-13T19:00:00.000Z", position: 0 },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [
              { id: "ev-1", tripId: "trip-1", name: "Dinner", startAt: "2026-05-13T19:00:00.000Z", position: 0 },
              {
                id: "ev-2",
                tripId: "trip-1",
                name: "Sintra Day Trip",
                startAt: "2026-05-14T09:00:00.000Z",
                position: 0,
              },
              {
                id: "ev-outside",
                tripId: "trip-1",
                name: "Too Late",
                startAt: "2026-05-21T09:00:00.000Z",
                position: 0,
              },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            {
              id: "res-1",
              tripId: "trip-1",
              type: "lodging",
              provider: "Hotel Avenida Palace",
              startAt: "2026-05-13T15:00:00.000Z",
              endAt: "2026-05-14T11:00:00.000Z",
            },
          ],
        }),
      });

    const result = await listTripsForUser("user-1", new Date("2026-05-13T12:00:00.000Z"));

    expect(result).toHaveLength(1);
    expect(result[0].todayEvents.map((event) => event.name)).toEqual(["Check-in — Hotel Avenida Palace", "Dinner"]);
    expect(result[0].summaryEvents.map((event) => event.name)).toEqual([
      "Check-in — Hotel Avenida Palace",
      "Dinner",
      "Sintra Day Trip",
      "Check-out — Hotel Avenida Palace",
    ]);
  });

  it("keeps the current local day's Linked Events when now is a late evening west of UTC", async () => {
    // Regression: "today" must be the wall-clock date, not now.toISOString()'s UTC
    // date. `now` is a late-evening LOCAL instant (built with the local Date ctor so
    // the wall-clock date is May 13 in any runtime zone). Under the old UTC-based
    // todayISO, this rolled forward to May 14 west of UTC and dropped the Check-in.
    const lateEveningNow = new Date(2026, 4, 13, 22, 30);

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            orderBy: async () => [
              { trip: { id: "trip-1", name: "Lisbon Trip", startDate: "2026-05-13", endDate: "2026-05-20" } },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ groupBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ groupBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            {
              id: "res-1",
              tripId: "trip-1",
              type: "lodging",
              provider: "Hotel Avenida Palace",
              startAt: "2026-05-13T19:00:00.000Z",
              endAt: "2026-05-15T11:00:00.000Z",
            },
          ],
        }),
      });

    const result = await listTripsForUser("user-1", lateEveningNow);

    expect(result[0].todayEvents.map((event) => event.name)).toContain("Check-in — Hotel Avenida Palace");
    expect(result[0].summaryEvents.map((event) => event.name)).toContain("Check-in — Hotel Avenida Palace");
  });
});

describe("getTripDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertTripAccess.mockResolvedValue(undefined);
  });

  it("orders reservation documents by addedAt before mapping them onto reservations", async () => {
    const reservationDocOrderBy = vi.fn().mockResolvedValue([
      {
        id: "doc-older",
        reservationId: "res-1",
        addedAt: "2026-08-01T08:00:00.000Z",
        name: "older.pdf",
      },
      {
        id: "doc-newer",
        reservationId: "res-1",
        addedAt: "2026-08-02T08:00:00.000Z",
        name: "newer.pdf",
      },
    ]);

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      // notes
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            { id: "res-1", tripId: "trip-1", type: "flight", provider: "Acme", startAt: null, endAt: null },
          ],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: reservationDocOrderBy,
          }),
        }),
      });

    const result = await getTripDetail("trip-1", "user-1");

    // Collaborator photos reach trip cards and the share dialog only through this column.
    expect(
      mockDbSelect.mock.calls.some(
        ([columns]) => columns?.username === "users.username" && columns?.image === "users.image"
      )
    ).toBe(true);
    expect(reservationDocOrderBy).toHaveBeenCalledTimes(1);
    expect(reservationDocOrderBy.mock.calls[0]).toHaveLength(2);
    expect(result?.reservations[0]?.documents).toEqual([
      expect.objectContaining({ id: "doc-older" }),
      expect.objectContaining({ id: "doc-newer" }),
    ]);
  });

  it("returns all trip expenses (including unlinked ones) in the payload", async () => {
    mockDbSelect
      // trip
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
        }),
      })
      // days
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      // events
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      // trip docs
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      // collaborators
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      // packing items
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      // packing lists
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      // notes
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      // reservations
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      // expenses
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            {
              id: "expense-event",
              tripId: "trip-1",
              eventId: "event-1",
              reservationId: null,
              category: "food",
              amount: "10",
              currency: "USD",
              convertedAmountTrip: "10",
              date: "2026-08-01",
            },
            {
              id: "expense-unlinked",
              tripId: "trip-1",
              eventId: null,
              reservationId: null,
              category: "misc",
              amount: "25",
              currency: "USD",
              convertedAmountTrip: "25",
              date: "2026-08-02",
            },
          ],
        }),
      });

    const result = await getTripDetail("trip-1", "user-1");

    expect(result?.expenses.map((expense) => expense.id)).toEqual(["expense-event", "expense-unlinked"]);
  });

  it("threads the resolved role into the trip mapper and returns it as accessRole", async () => {
    mockAssertTripAccess.mockResolvedValue("editor");

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) });

    const result = await getTripDetail("trip-1", "user-1");

    expect(mockDbTripToType).toHaveBeenCalledWith(expect.objectContaining({ id: "trip-1" }), {
      role: "editor",
    });
    expect(result?.accessRole).toBe("editor");
  });

  it("omits the expenses list and reservation-linked expense for a viewer role", async () => {
    mockAssertTripAccess.mockResolvedValue("viewer");

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            { id: "res-1", tripId: "trip-1", type: "flight", provider: "Acme", startAt: null, endAt: null },
          ],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            {
              id: "expense-1",
              tripId: "trip-1",
              eventId: null,
              reservationId: "res-1",
              category: "food",
              amount: "50",
              currency: "USD",
              date: "2026-08-01",
            },
          ],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) });

    const result = await getTripDetail("trip-1", "user-1");

    expect(result?.expenses).toEqual([]);
    expect(result?.reservations[0]?.expense).toBeUndefined();
    expect(result?.reservations[0]).not.toHaveProperty("expense");
    expect(result?.accessRole).toBe("viewer");
  });

  it("includes the expenses list and reservation-linked expense for an editor role", async () => {
    mockAssertTripAccess.mockResolvedValue("editor");

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            { id: "res-1", tripId: "trip-1", type: "flight", provider: "Acme", startAt: null, endAt: null },
          ],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            {
              id: "expense-1",
              tripId: "trip-1",
              eventId: null,
              reservationId: "res-1",
              category: "food",
              amount: "50",
              currency: "USD",
              date: "2026-08-01",
            },
          ],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) });

    const result = await getTripDetail("trip-1", "user-1");

    expect(result?.expenses).toEqual([{ id: "expense-1" }]);
    expect(result?.reservations[0]?.expense).toEqual({ id: "expense-1" });
  });

  it("omits an unscheduled event's linked expense for a viewer role", async () => {
    mockAssertTripAccess.mockResolvedValue("viewer");

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: async () => [
              {
                id: "event-1",
                dayId: null,
                tripId: "trip-1",
                name: "Museum",
                position: 0,
                startAt: null,
                endAt: null,
                displacedDate: null,
              },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [
            {
              id: "expense-1",
              tripId: "trip-1",
              eventId: "event-1",
              reservationId: null,
              category: "food",
              amount: "20",
              currency: "USD",
              date: "2026-08-01",
            },
          ],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) });

    const result = await getTripDetail("trip-1", "user-1");

    expect(result?.unscheduledEvents[0]?.expense).toBeUndefined();
    expect(result?.unscheduledEvents[0]).not.toHaveProperty("expense");
  });

  it("attaches or omits a day-scheduled event's linked expense based on role", async () => {
    async function runForRole(role: string) {
      mockAssertTripAccess.mockResolvedValue(role);

      mockDbSelect
        .mockReturnValueOnce({
          from: () => ({
            where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
          }),
        })
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              orderBy: async () => [{ id: "day-1", dayNumber: 1, date: "2026-08-01", label: "Day 1" }],
            }),
          }),
        })
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              orderBy: async () => [
                {
                  id: "event-1",
                  dayId: "day-1",
                  tripId: "trip-1",
                  name: "Museum",
                  position: 0,
                  startAt: null,
                  endAt: null,
                  displacedDate: null,
                },
              ],
            }),
          }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
        .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
        .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
        .mockReturnValueOnce({
          from: () => ({
            where: async () => [
              {
                id: "expense-1",
                tripId: "trip-1",
                eventId: "event-1",
                reservationId: null,
                category: "food",
                amount: "20",
                currency: "USD",
                date: "2026-08-01",
              },
            ],
          }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
        .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
        .mockReturnValueOnce({ from: () => ({ where: async () => [] }) });

      return getTripDetail("trip-1", "user-1");
    }

    const viewerResult = await runForRole("viewer");
    expect(viewerResult?.days[0]?.events[0]?.expense).toBeUndefined();
    expect(viewerResult?.days[0]?.events[0]).not.toHaveProperty("expense");

    vi.clearAllMocks();
    mockAssertTripAccess.mockResolvedValue("editor");

    const editorResult = await runForRole("editor");
    expect(editorResult?.days[0]?.events[0]?.expense).toEqual({ id: "expense-1" });
  });

  it("maps trip notes into the payload in persisted position order", async () => {
    const noteRows = [
      { id: "note-newest", tripId: "trip-1", position: 0 },
      { id: "note-older", tripId: "trip-1", position: 1 },
    ];
    const noteOrderBy = vi.fn().mockResolvedValue(noteRows);

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }],
        }),
      })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: noteOrderBy }) }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [] }) });

    const result = await getTripDetail("trip-1", "user-1");

    expect(noteOrderBy).toHaveBeenCalledWith("notes.position", "notes.id");
    expect(mockDbTripNoteToType).toHaveBeenCalledTimes(2);
    expect(result?.notes.map((note) => note.id)).toEqual(["note-newest", "note-older"]);
  });

  // The API hashes this payload into an ETag, so every collection needs a total order: positions repeat per day and
  // per list, and an unordered read lets Postgres return identical state in a different order.
  function recordingSelect(orderCalls: Map<unknown, unknown[][]>) {
    const rowsByTable = new Map<unknown, unknown[]>([
      [schemaTokens.trips, [{ id: "trip-1", name: "Trip", startDate: "2026-08-01", endDate: "2026-08-05" }]],
      [schemaTokens.days, [{ id: "day-1", dayNumber: 1, date: "2026-08-01", label: "Day 1" }]],
      [
        schemaTokens.events,
        [{ id: "event-1", dayId: "day-1", tripId: "trip-1", name: "Museum", position: 0, startAt: null, endAt: null }],
      ],
      [schemaTokens.itineraryChecklists, [{ id: "checklist-1", dayId: "day-1", position: 0 }]],
      [
        schemaTokens.reservations,
        [{ id: "res-1", tripId: "trip-1", type: "flight", provider: "Acme", startAt: null, endAt: null }],
      ],
    ]);
    return () => ({
      from: (table: unknown) => ({
        where: () => {
          const rows = Promise.resolve(rowsByTable.get(table) ?? []);
          return Object.assign(rows, {
            orderBy: (...args: unknown[]) => {
              orderCalls.set(table, [...(orderCalls.get(table) ?? []), args]);
              return rows;
            },
          });
        },
      }),
    });
  }

  it("orders every payload collection by a unique tiebreaker", async () => {
    const orderCalls = new Map<unknown, unknown[][]>();
    mockDbSelect.mockImplementation(recordingSelect(orderCalls));

    await getTripDetail("trip-1", "user-1");

    const lastOrder = (table: unknown) => orderCalls.get(table)?.at(-1);
    expect(lastOrder(schemaTokens.events)).toEqual(["events.position", "events.id"]);
    expect(lastOrder(schemaTokens.collaborators)).toEqual(["collaborators.id"]);
    expect(lastOrder(schemaTokens.packingItems)).toEqual(["packingItems.position", "packingItems.id"]);
    expect(lastOrder(schemaTokens.tripPackingLists)).toEqual(["tripPackingLists.position", "tripPackingLists.id"]);
    expect(lastOrder(schemaTokens.notes)).toEqual(["notes.position", "notes.id"]);
    expect(lastOrder(schemaTokens.reservations)).toEqual(["reservations.id"]);
    expect(lastOrder(schemaTokens.expenses)).toEqual(["expenses.id"]);
    expect(lastOrder(schemaTokens.itineraryNotes)).toEqual(["itineraryNotes.position", "itineraryNotes.id"]);
    expect(lastOrder(schemaTokens.itineraryChecklists)).toEqual([
      "itineraryChecklists.position",
      "itineraryChecklists.id",
    ]);
    expect(lastOrder(schemaTokens.checklistItems)).toEqual(["checklistItems.createdAt", "checklistItems.id"]);
    // Trip, reservation and event documents: newest first, then id.
    expect(orderCalls.get(schemaTokens.documents)).toHaveLength(3);
    for (const args of orderCalls.get(schemaTokens.documents) ?? []) expect(args).toHaveLength(2);
    mockDbSelect.mockReset();
  });

  it("reads through the executor it is given, so a caller can hold one snapshot", async () => {
    const orderCalls = new Map<unknown, unknown[][]>();
    const executorSelect = vi.fn<(...args: unknown[]) => MockChain>(recordingSelect(orderCalls));
    const executor = { select: (...args: unknown[]) => withPassthroughJoins(executorSelect(...args)) };

    const result = await getTripDetail("trip-1", "user-1", executor as never);

    expect(result?.trip.id).toBe("trip-1");
    expect(executorSelect).toHaveBeenCalled();
    expect(mockDbSelect).not.toHaveBeenCalled();
  });
});

describe("listExpensesForUserInRange", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("applies any-date-overlap inclusion rule and returns trips for user", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: async () => [
              { trip: { id: "trip-1", name: "Lisbon Trip", startDate: "2026-05-01", endDate: "2026-05-10" } },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      });

    const result = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");

    expect(result.trips).toEqual([expect.objectContaining({ id: "trip-1", name: "Lisbon Trip" })]);
  });

  it("returns mapped expenses with dbExpenseToType", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: async () => [
              { trip: { id: "trip-1", name: "Lisbon Trip", startDate: "2026-05-01", endDate: "2026-05-10" } },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [{ id: "expense-1", tripId: "trip-1", category: "food", amount: "10" }],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      });

    const result = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");

    expect(result.expenses).toEqual([{ id: "expense-1" }]);
  });

  it("threads aggregated day totals onto dateless trips", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: async () => [{ trip: { id: "trip-1", name: "Flex Trip", startDate: null, endDate: null } }],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [{ tripId: "trip-1", dayTotal: 3 }],
          }),
        }),
      });

    const result = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");

    expect(result.trips).toEqual([expect.objectContaining({ id: "trip-1", name: "Flex Trip", dayTotal: 3 })]);
  });

  it("applies a ne(role, viewer) predicate to the collaborator join condition", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: async () => [
              { trip: { id: "trip-1", name: "Editor Trip", startDate: "2026-05-01", endDate: "2026-05-10" } },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      });

    const result = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");

    expect(ne).toHaveBeenCalledWith(schemaTokens.collaborators.role, "viewer");
    expect(and).toHaveBeenCalledWith("eq", "eq", "ne");
    expect(result.trips).toEqual([expect.objectContaining({ id: "trip-1" })]);
    expect(result.expenses).toEqual([]);
  });

  it("returns every non-viewer trip when a call spans both an editor and a manager trip", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: async () => [
              { trip: { id: "trip-editor", name: "Editor Trip", startDate: "2026-05-01", endDate: "2026-05-10" } },
              { trip: { id: "trip-manager", name: "Manager Trip", startDate: "2026-06-01", endDate: "2026-06-10" } },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      });

    const result = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");

    expect(result.trips.map((trip) => trip.id)).toEqual(["trip-editor", "trip-manager"]);
  });

  it("dedupes a trip that matches twice because the user has two collaborator rows on it", async () => {
    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: async () => [
              { trip: { id: "trip-1", name: "Shared Trip", startDate: "2026-05-01", endDate: "2026-05-10" } },
              { trip: { id: "trip-1", name: "Shared Trip", startDate: "2026-05-01", endDate: "2026-05-10" } },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      });

    const result = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");

    expect(result.trips.map((trip) => trip.id)).toEqual(["trip-1"]);
  });

  it("includes a trip on the next call once the user's role is no longer viewer", async () => {
    mockDbSelect.mockReturnValueOnce({
      from: () => ({
        innerJoin: () => ({
          where: async () => [],
        }),
      }),
    });

    const whileViewer = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");
    expect(whileViewer.trips).toEqual([]);

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: async () => [
              { trip: { id: "trip-1", name: "Promoted Trip", startDate: "2026-05-01", endDate: "2026-05-10" } },
            ],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => [],
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: async () => [],
          }),
        }),
      });

    const afterPromotion = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");
    expect(afterPromotion.trips).toEqual([expect.objectContaining({ id: "trip-1" })]);
  });

  it("returns empty trips and expenses when the user has no trips in range", async () => {
    mockDbSelect.mockReturnValueOnce({
      from: () => ({
        innerJoin: () => ({
          where: async () => [],
        }),
      }),
    });

    const result = await listExpensesForUserInRange("user-1", "2026-01-01", "2026-12-31");

    expect(result).toEqual({ trips: [], expenses: [] });
  });
});

describe("getUserById", () => {
  const userRow = {
    id: "user-1",
    name: "Ada",
    username: "ada",
    image: "/api/storage/user-avatars/user-1/ada.webp" as string | null,
    dateFormat: "MDY",
    currency: "USD",
    distanceUnit: "mi",
    passportNumber: null as string | null,
    passportExpiry: null,
    passportNationality: null,
    knownTravelerNumber: null as string | null,
    defaultCoverType: "photo",
    warningThreshold: 80,
    dangerThreshold: 100,
    transitMode: "driving",
    walkThresholdMeters: 800,
  };

  function mockUserRow(row: typeof userRow | undefined) {
    mockDbSelect.mockReturnValueOnce({ from: () => ({ where: async () => (row ? [row] : []) }) });
    for (let i = 0; i < 3; i++) {
      mockDbSelect.mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) });
    }
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DATA_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  });

  it("decrypts the passport and Known Traveler Numbers it returns", async () => {
    mockUserRow({ ...userRow, passportNumber: encryptField("X1234567"), knownTravelerNumber: encryptField("KTN-42") });
    const user = await getUserById("user-1");
    expect(user?.passportNumber).toBe("X1234567");
    expect(user?.knownTravelerNumber).toBe("KTN-42");
  });

  it("passes plaintext from before encryption through, and keeps empty values empty", async () => {
    mockUserRow({ ...userRow, passportNumber: "LEGACY99" });
    const user = await getUserById("user-1");
    expect(user?.passportNumber).toBe("LEGACY99");
    expect(user?.knownTravelerNumber).toBeNull();
  });

  it("selects the profile photo and returns it, or null when there is none", async () => {
    mockUserRow(userRow);
    const withPhoto = await getUserById("user-1");
    expect(mockDbSelect.mock.calls[0][0]).toMatchObject({ image: "users.image" });
    expect(withPhoto?.image).toBe("/api/storage/user-avatars/user-1/ada.webp");

    mockUserRow({ ...userRow, image: null });
    expect((await getUserById("user-1"))?.image).toBeNull();
  });

  it("never selects credentials, MFA secrets, recovery codes or the role", async () => {
    mockUserRow(userRow);
    await getUserById("user-1");
    const selected = Object.keys(mockDbSelect.mock.calls[0][0]);
    for (const forbidden of [
      "passwordHash",
      "totpSecret",
      "totpPendingSecret",
      "totpLastStep",
      "recoveryCodes",
      "role",
    ]) {
      expect(selected).not.toContain(forbidden);
    }
  });

  it("returns null for an unknown user", async () => {
    mockUserRow(undefined);
    expect(await getUserById("missing")).toBeNull();
  });
});

describe("getSharedOwnedTrips", () => {
  function mockOwnedTrips(rows: { id: string; name: string }[]) {
    mockDbSelect.mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: async () => rows }) }) });
  }

  function mockMembers(rows: unknown[]) {
    mockDbSelect.mockReturnValueOnce({ from: () => ({ where: async () => rows }) });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks keeps queued mockReturnValueOnce results, and earlier suites leave some behind.
    mockDbSelect.mockReset();
  });

  it("returns only owned trips someone else is on, with that trip's suggested new owner", async () => {
    mockOwnedTrips([
      { id: "trip-shared", name: "Lisbon Escape" },
      { id: "trip-solo", name: "Weekend in Porto" },
    ]);
    mockMembers([
      { id: "c1", tripId: "trip-shared", userId: "user-1", name: "Me", role: CollaboratorRole.Manager, addedAt: null },
      {
        id: "c2",
        tripId: "trip-shared",
        userId: "user-bo",
        name: "Bo",
        role: CollaboratorRole.Editor,
        addedAt: new Date("2026-02-01T00:00:00.000Z"),
      },
      { id: "c3", tripId: "trip-solo", userId: "user-1", name: "Me", role: CollaboratorRole.Manager, addedAt: null },
    ]);

    await expect(getSharedOwnedTrips("user-1")).resolves.toEqual([
      {
        tripId: "trip-shared",
        name: "Lisbon Escape",
        memberCount: 2,
        collaborators: [{ userId: "user-bo", name: "Bo", role: CollaboratorRole.Editor }],
        suggestedHeirUserId: "user-bo",
      },
    ]);
    expect(mockDbSelect).toHaveBeenCalledTimes(2);
  });

  it("skips the member lookup when the user owns no trips", async () => {
    mockOwnedTrips([]);

    await expect(getSharedOwnedTrips("user-1")).resolves.toEqual([]);
    expect(mockDbSelect).toHaveBeenCalledTimes(1);
  });
});

describe("getTemplateWithItems", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads ownership, template and items in one statement even if the id is replaced afterwards", async () => {
    const owned = { id: "template", userId: "owner", name: "Original" };
    const originalItem = { id: "item", templateId: "template", text: "Original item", position: 0 };
    const foreignItem = { id: "other", templateId: "template", text: "Foreign item", position: 0 };
    let replaced = false;
    const orderBy = vi.fn(async () => {
      const snapshot = [{ template: owned, item: originalItem }];
      replaced = true;
      return snapshot;
    });
    const where = vi.fn(() => ({ orderBy }));
    const leftJoin = vi.fn(() => ({ where }));
    mockDbSelect.mockImplementation(() => ({
      from: () => (replaced ? { where: async () => [foreignItem] } : { leftJoin }),
    }));

    await expect(getTemplateWithItems("template", "owner")).resolves.toEqual({
      template: owned,
      items: [originalItem],
    });
    expect(mockDbSelect).toHaveBeenCalledOnce();
    expect(leftJoin).toHaveBeenCalledWith(schemaTokens.packingTemplateItems, "eq");
    expect(eq).toHaveBeenCalledWith("items.templateId", "templates.id");
    expect(eq).toHaveBeenCalledWith("templates.id", "template");
    expect(eq).toHaveBeenCalledWith("templates.userId", "owner");
    expect(where).toHaveBeenCalledWith("and");
  });

  it("returns an empty item list or null for an absent owned template", async () => {
    const query = (rows: unknown[]) => ({
      from: () => ({ leftJoin: () => ({ where: () => ({ orderBy: async () => rows }) }) }),
    });
    mockDbSelect
      .mockReturnValueOnce(query([{ template: { id: "template" }, item: null }]))
      .mockReturnValueOnce(query([]));
    await expect(getTemplateWithItems("template", "owner")).resolves.toEqual({
      template: { id: "template" },
      items: [],
    });
    await expect(getTemplateWithItems("template", "owner")).resolves.toBeNull();
  });
});
