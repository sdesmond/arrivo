// @vitest-environment node
import { expect, it } from "vitest";
import type { events } from "@/db/schema";
import { dbEventToType } from "@/lib/db-mappers";
import { eventResponse, tripEventDetailResponse } from "./events";

const row = {
  version: 4,
  id: "123e4567-e89b-42d3-a456-426614174000",
  tripId: "123e4567-e89b-42d3-a456-426614174001",
  dayId: "123e4567-e89b-42d3-a456-426614174002",
  name: "Dinner",
  startAt: new Date("2026-08-02T19:00:00.000Z"),
  endAt: null,
  displacedDate: "2026-08-02",
  locationName: "Bistro",
  locationAddress: "1 Main St",
  locationLat: 1.5,
  locationLng: -2.5,
  confirmationNumber: "ABC",
  note: "Window seat",
  position: 3,
} as unknown as typeof events.$inferSelect;

it("matches the mapped event row, full and sparse", () => {
  const full = JSON.parse(JSON.stringify(dbEventToType(row)));
  expect(eventResponse.schema.safeParse(full).success).toBe(true);
  const sparse = JSON.parse(
    JSON.stringify(
      dbEventToType({
        ...row,
        dayId: null,
        startAt: null,
        displacedDate: null,
        locationName: null,
        locationAddress: null,
        locationLat: null,
        locationLng: null,
        confirmationNumber: null,
        note: null,
      })
    )
  );
  expect(eventResponse.schema.safeParse(sparse).success).toBe(true);
});

it("rejects a field the event update never sends", () => {
  const body = JSON.parse(JSON.stringify(dbEventToType(row)));
  expect(eventResponse.schema.safeParse({ ...body, docs: [] }).success).toBe(false);
  expect(eventResponse.schema.safeParse({ ...body, position: "3" }).success).toBe(false);
});

it("carries the row version and refuses a body without it", () => {
  const body = JSON.parse(JSON.stringify(dbEventToType(row)));
  expect(body.version).toBe(4);
  const withoutVersion = { ...body };
  delete withoutVersion.version;
  expect(eventResponse.schema.safeParse(withoutVersion).success).toBe(false);
  expect(eventResponse.schema.safeParse({ ...body, version: "4" }).success).toBe(false);
});

it("accepts a stored event with expense and docs and a reservation-derived event in the detail shape", () => {
  const stored = JSON.parse(JSON.stringify(dbEventToType(row)));
  expect(tripEventDetailResponse.schema.safeParse(stored).success).toBe(true);
  const linked = {
    version: 1,
    id: `linked-${row.tripId}-start`,
    tripId: row.tripId,
    name: "Depart",
    startAt: "2026-08-02T19:00:00.000Z",
    linkedReservationId: row.tripId,
    reservationType: "flight",
    position: -9_000_000_000_000,
  };
  expect(tripEventDetailResponse.schema.safeParse(linked).success).toBe(true);
  expect(tripEventDetailResponse.schema.safeParse({ ...stored, docs: [], location: {} }).success).toBe(false);
  expect(tripEventDetailResponse.schema.safeParse({ ...linked, reservationType: "boat" }).success).toBe(false);
});
