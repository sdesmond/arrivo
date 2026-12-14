// @vitest-environment node
import { expect, it } from "vitest";
import type { itineraryNotes, notes } from "@/db/schema";
import { dbNoteToType, dbTripNoteToType } from "@/lib/db-mappers";
import { noteResponse, tripNoteOrderResponse, tripNoteResponse } from "./notes";

const id = "123e4567-e89b-42d3-a456-426614174000";
const parent = "123e4567-e89b-42d3-a456-426614174001";
const date = new Date("2026-08-02T10:00:00.000Z");
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

it("matches a mapped day note, full and sparse", () => {
  const row = { id, version: 1, dayId: parent, position: 2, content: "Hi", createdAt: date, updatedAt: date };
  expect(
    noteResponse.schema.safeParse(wire(dbNoteToType(row as unknown as typeof itineraryNotes.$inferSelect))).success
  ).toBe(true);
  const sparse = dbNoteToType({ ...row, createdAt: null, updatedAt: null } as never);
  expect(noteResponse.schema.safeParse(wire(sparse)).success).toBe(true);
  expect(noteResponse.schema.safeParse({ ...wire(sparse), tripId: parent }).success).toBe(false);
});

it("matches a mapped trip note, full and sparse", () => {
  const row = { id, version: 1, tripId: parent, position: 0, title: "T", body: "B", createdAt: date, updatedAt: date };
  expect(
    tripNoteResponse.schema.safeParse(wire(dbTripNoteToType(row as unknown as typeof notes.$inferSelect))).success
  ).toBe(true);
  const sparse = dbTripNoteToType({ ...row, title: null, body: null, createdAt: null, updatedAt: null } as never);
  expect(tripNoteResponse.schema.safeParse(wire(sparse)).success).toBe(true);
  expect(tripNoteResponse.schema.safeParse({ ...wire(sparse), dayId: parent }).success).toBe(false);
});

it("matches the trip note order and refuses a non-id", () => {
  expect(tripNoteOrderResponse.schema.safeParse({ tripId: parent, noteIds: [id] }).success).toBe(true);
  expect(tripNoteOrderResponse.schema.safeParse({ tripId: parent, noteIds: [] }).success).toBe(true);
  expect(tripNoteOrderResponse.schema.safeParse({ tripId: parent, noteIds: ["x"] }).success).toBe(false);
});
