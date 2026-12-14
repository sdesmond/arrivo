// @vitest-environment node
import { expect, it } from "vitest";
import type { days } from "@/db/schema";
import { dbDayToType } from "@/lib/db-mappers";
import { dayOrderResponse, dayResponse } from "./days";

const id = "123e4567-e89b-42d3-a456-426614174000";
const parent = "123e4567-e89b-42d3-a456-426614174001";
const row = {
  id,
  version: 2,
  tripId: parent,
  dayNumber: 1,
  date: "2026-08-02",
  label: "Day 1",
  subtitle: "Arrive",
  weather: "Sunny",
  travelSummary: "2h",
} as unknown as typeof days.$inferSelect;
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

it("matches a mapped day, full and sparse", () => {
  expect(dayResponse.schema.safeParse(wire(dbDayToType(row))).success).toBe(true);
  const sparse = dbDayToType({ ...row, date: null, subtitle: null, weather: null, travelSummary: null } as never);
  expect(dayResponse.schema.safeParse(wire(sparse)).success).toBe(true);
  expect(dayResponse.schema.safeParse({ ...wire(sparse), events: [] }).success).toBe(false);
});

it("matches the day order and refuses an unknown item type", () => {
  const items = [
    { type: "event", id },
    { type: "note", id: parent },
  ];
  expect(dayOrderResponse.schema.safeParse({ dayId: id, items }).success).toBe(true);
  expect(dayOrderResponse.schema.safeParse({ dayId: id, items: [] }).success).toBe(true);
  expect(dayOrderResponse.schema.safeParse({ dayId: id, items: [{ type: "doc", id }] }).success).toBe(false);
});
