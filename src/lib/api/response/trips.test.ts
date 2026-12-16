// @vitest-environment node
import { expect, it } from "vitest";
import type { trips } from "@/db/schema";
import {
  dbChecklistToType,
  dbCollabToType,
  dbDocToType,
  dbEventToType,
  dbExpenseToType,
  dbPackingItemToType,
  dbPackingListToType,
  dbReservationToType,
  dbTripNoteToType,
  dbTripToType,
} from "@/lib/db-mappers";
import { deriveLinkedEvents } from "@/lib/linked-events";
import { tripDetailResponse, tripListResponse } from "./trips";

const uuid = (suffix: number) => `123e4567-e89b-42d3-a456-4266141740${String(suffix).padStart(2, "0")}`;
const at = new Date("2026-08-02T10:00:00.000Z");
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

const tripRow = {
  id: uuid(1),
  version: 2,
  name: "Rome",
  startDate: "2026-08-01",
  endDate: "2026-08-05",
  coverImageUrl: "/cover.jpg",
  coverPhotographer: "Ada",
  coverPhotographerUrl: "https://example.com",
  destinationName: "Rome",
  destinationCountry: "Italy",
  destinationCountryCode: "IT",
  notes: "Note",
  budgetTotal: "1200.50",
  budgetCurrency: "EUR",
  tags: ["food"],
  transitMode: "walk",
} as unknown as typeof trips.$inferSelect;
const docRow = {
  id: uuid(2),
  version: 1,
  tripId: tripRow.id,
  eventId: null,
  reservationId: null,
  name: "Plan.pdf",
  kind: "pdf",
  size: "1 MB",
  url: "/f.pdf",
  previewLines: [{ text: "x", level: "b" }],
  addedAt: at,
};
const expenseRow = {
  id: uuid(3),
  version: 1,
  tripId: tripRow.id,
  eventId: uuid(4),
  reservationId: null,
  category: "food",
  amount: "12.50",
  currency: "EUR",
  convertedAmountTrip: null,
  conversionRateTrip: null,
  convertedCurrencyTrip: null,
  convertedAmountProfile: null,
  conversionRateProfile: null,
  convertedCurrencyProfile: null,
  date: "2026-08-02",
  note: null,
  createdAt: at,
  updatedAt: at,
};
const eventRow = {
  id: uuid(4),
  version: 1,
  tripId: tripRow.id,
  dayId: uuid(5),
  name: "Dinner",
  startAt: at,
  endAt: null,
  displacedDate: null,
  locationName: "Bistro",
  locationAddress: null,
  locationLat: 1.5,
  locationLng: 2.5,
  confirmationNumber: null,
  note: null,
  position: 1,
};
const reservationRow = {
  id: uuid(6),
  version: 1,
  tripId: tripRow.id,
  type: "flight",
  provider: "Delta",
  startAt: at,
  endAt: new Date("2026-08-03T10:00:00.000Z"),
  confirmationCode: null,
  serviceNumber: "DL1",
  notes: null,
  createdAt: at,
  updatedAt: at,
};
const collaboratorRow = {
  id: uuid(7),
  name: "Ada",
  initials: "A",
  role: "editor",
  isCreator: false,
  tintBg: "#fff",
  tintFg: "#000",
  username: "ada",
  image: null,
};

function detail() {
  const reservation = {
    ...dbReservationToType(reservationRow as never),
    expense: dbExpenseToType(expenseRow as never),
    documents: [dbDocToType({ ...docRow, reservationId: reservationRow.id } as never)],
  };
  const event = {
    ...dbEventToType(eventRow as never),
    expense: dbExpenseToType(expenseRow as never),
    docs: [dbDocToType({ ...docRow, eventId: eventRow.id } as never)],
  };
  return {
    trip: dbTripToType(tripRow, { role: "manager" }),
    days: [
      {
        id: uuid(5),
        dayNumber: 1,
        date: "2026-08-02",
        label: "Day 1",
        subtitle: "Arrive",
        weather: "Sunny",
        travelSummary: "2h",
        events: [...deriveLinkedEvents([reservation]), event],
        notes: [{ id: uuid(8), content: "Note", position: 2 }],
        checklists: [
          dbChecklistToType(
            {
              id: uuid(9),
              version: 1,
              dayId: uuid(5),
              position: 3,
              title: "Pack",
              createdAt: at,
              updatedAt: at,
            } as never,
            [
              { id: uuid(10), version: 1, checklistId: uuid(9), content: "Passport", isChecked: false, createdAt: at },
            ] as never
          ),
        ],
      },
    ],
    unscheduledEvents: [{ ...dbEventToType({ ...eventRow, dayId: null } as never), docs: [] }],
    docs: [dbDocToType(docRow as never)],
    collaborators: [dbCollabToType(collaboratorRow as never)],
    packingItems: [
      dbPackingItemToType({
        id: uuid(11),
        version: 1,
        name: "Socks",
        done: false,
        tripId: tripRow.id,
        listId: null,
        position: 0,
        isLabel: false,
        labelId: null,
      } as never),
    ],
    packingLists: [
      dbPackingListToType({
        id: uuid(12),
        version: 1,
        tripId: tripRow.id,
        name: "Beach",
        position: 0,
        createdAt: at,
      } as never),
    ],
    reservations: [reservation],
    expenses: [dbExpenseToType(expenseRow as never)],
    notes: [
      dbTripNoteToType({
        id: uuid(13),
        version: 1,
        tripId: tripRow.id,
        position: 0,
        title: "T",
        body: "B",
        createdAt: at,
        updatedAt: at,
      } as never),
    ],
    accessRole: "manager",
  };
}

it("accepts the full snapshot at every nesting level, including linked events", () => {
  const body = wire(detail());
  expect(body.days[0].events[0].id).toMatch(/^linked-/);
  expect(tripDetailResponse.schema.safeParse(body).success).toBe(true);
});

it("accepts an empty snapshot and a sparse trip", () => {
  const empty = {
    ...detail(),
    trip: dbTripToType({
      ...tripRow,
      startDate: null,
      endDate: null,
      budgetTotal: null,
      transitMode: null,
      notes: null,
    } as never),
    days: [],
    unscheduledEvents: [],
    docs: [],
    collaborators: [],
    packingItems: [],
    packingLists: [],
    reservations: [],
    expenses: [],
    notes: [],
    accessRole: "viewer",
  };
  expect(tripDetailResponse.schema.safeParse(wire(empty)).success).toBe(true);
});

it("rejects an unlisted field at the top, in a day and in an event", () => {
  const body = wire(detail());
  expect(tripDetailResponse.schema.safeParse({ ...body, extra: 1 }).success).toBe(false);
  const day = { ...body.days[0], today: true };
  expect(tripDetailResponse.schema.safeParse({ ...body, days: [day] }).success).toBe(false);
  const event = { ...body.days[0].events[1], createdAt: "2026-08-02T10:00:00.000Z" };
  expect(tripDetailResponse.schema.safeParse({ ...body, days: [{ ...body.days[0], events: [event] }] }).success).toBe(
    false
  );
});

it("accepts the trip list with the caller's role, progress, documents and today's events", () => {
  const event = dbEventToType(eventRow as never);
  const listed = {
    ...dbTripToType(tripRow, { role: "editor" }),
    accessRole: "editor",
    dayTotal: 5,
    packingProgress: { checked: 1, total: 3 },
    docs: [dbDocToType(docRow as never)],
    collaborators: [dbCollabToType(collaboratorRow as never)],
  };
  const body = { trips: [{ trip: listed, todayEvents: [event], summaryEvents: [] }] };
  expect(tripListResponse.schema.safeParse(wire(body)).success).toBe(true);
  expect(tripListResponse.schema.safeParse({ trips: [] }).success).toBe(true);
  const { accessRole: _omitted, ...withoutRole } = listed;
  void _omitted;
  expect(
    tripListResponse.schema.safeParse(wire({ trips: [{ trip: withoutRole, todayEvents: [], summaryEvents: [] }] }))
      .success
  ).toBe(false);
});
