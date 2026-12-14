// @vitest-environment node
import { expect, it } from "vitest";
import type { documents, expenses, reservations } from "@/db/schema";
import { dbDocToType, dbExpenseToType, dbReservationToType } from "@/lib/db-mappers";
import { reservationListResponse, reservationResponse } from "./reservations";

const row = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  version: 3,
  tripId: "123e4567-e89b-42d3-a456-426614174001",
  type: "flight",
  provider: "Delta",
  startAt: new Date("2026-08-02T10:00:00.000Z"),
  endAt: new Date("2026-08-02T14:00:00.000Z"),
  startAddress: "JFK",
  startLocationName: "JFK",
  startLocationLat: 40.6,
  startLocationLng: -73.7,
  endAddress: "LAX",
  endLocationName: "LAX",
  endLocationLat: 33.9,
  endLocationLng: -118.4,
  confirmationCode: "ABC123",
  serviceNumber: "DL1",
  notes: "Aisle",
  createdAt: new Date("2026-07-01T10:00:00.000Z"),
  updatedAt: new Date("2026-07-02T10:00:00.000Z"),
} as unknown as typeof reservations.$inferSelect;
const expenseRow = {
  id: "123e4567-e89b-42d3-a456-426614174002",
  version: 1,
  tripId: row.tripId,
  eventId: null,
  reservationId: row.id,
  category: "flights",
  amount: "200.00",
  currency: "USD",
  convertedAmountTrip: null,
  conversionRateTrip: null,
  convertedCurrencyTrip: null,
  convertedAmountProfile: null,
  conversionRateProfile: null,
  convertedCurrencyProfile: null,
  date: "2026-08-02",
  note: null,
  createdAt: null,
  updatedAt: null,
} as unknown as typeof expenses.$inferSelect;
const docRow = {
  id: "123e4567-e89b-42d3-a456-426614174003",
  version: 1,
  tripId: row.tripId,
  eventId: null,
  reservationId: row.id,
  name: "Pass.pdf",
  kind: "pdf",
  size: null,
  url: null,
  previewLines: null,
  addedAt: new Date("2026-08-02T10:00:00.000Z"),
} as unknown as typeof documents.$inferSelect;
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

it("matches the bare row, the sparse row and the read shape with expense and documents", () => {
  expect(reservationResponse.schema.safeParse(wire(dbReservationToType(row))).success).toBe(true);
  const sparse = dbReservationToType({
    ...Object.fromEntries(Object.keys(row).map((key) => [key, null])),
    id: row.id,
    version: 1,
    tripId: row.tripId,
    type: "other",
    provider: "X",
  } as unknown as typeof row);
  expect(reservationResponse.schema.safeParse(wire(sparse)).success).toBe(true);
  const read = { ...dbReservationToType(row), expense: dbExpenseToType(expenseRow), documents: [dbDocToType(docRow)] };
  expect(reservationResponse.schema.safeParse(wire(read)).success).toBe(true);
  expect(reservationListResponse.schema.safeParse(wire({ reservations: [read] })).success).toBe(true);
  expect(reservationListResponse.schema.safeParse({ reservations: [] }).success).toBe(true);
});

it("rejects an unlisted field and an unknown type", () => {
  const body = wire(dbReservationToType(row));
  expect(reservationResponse.schema.safeParse({ ...body, extra: 1 }).success).toBe(false);
  expect(reservationResponse.schema.safeParse({ ...body, type: "boat" }).success).toBe(false);
});
