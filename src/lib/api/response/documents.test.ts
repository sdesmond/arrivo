// @vitest-environment node
import { expect, it } from "vitest";
import type { documents } from "@/db/schema";
import { dbDocToType } from "@/lib/db-mappers";
import { documentResponse } from "./documents";

const row = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  version: 2,
  tripId: "123e4567-e89b-42d3-a456-426614174001",
  eventId: null,
  reservationId: null,
  name: "Ticket.pdf",
  kind: "pdf",
  size: "1.2 MB",
  url: "/files/a.pdf",
  previewLines: [{ text: "Hello", level: "h" }],
  addedAt: new Date("2026-08-02T10:00:00.000Z"),
} as unknown as typeof documents.$inferSelect;
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

it("matches the mapped document, full and sparse, at every scope", () => {
  expect(documentResponse.schema.safeParse(wire(dbDocToType(row))).success).toBe(true);
  for (const scope of [{ eventId: "123e4567-e89b-42d3-a456-426614174002" }, { reservationId: row.id }]) {
    const mapped = dbDocToType({ ...row, ...scope } as typeof row);
    expect(documentResponse.schema.safeParse(wire(mapped)).success).toBe(true);
  }
  const sparse = dbDocToType({ ...row, size: null, url: null, previewLines: null } as unknown as typeof row);
  expect(documentResponse.schema.safeParse(wire(sparse)).success).toBe(true);
});

it("rejects an unlisted field, an unknown kind and a bad preview level", () => {
  const body = wire(dbDocToType(row));
  expect(documentResponse.schema.safeParse({ ...body, tripId: row.tripId }).success).toBe(false);
  expect(documentResponse.schema.safeParse({ ...body, kind: 5 }).success).toBe(false);
  expect(documentResponse.schema.safeParse({ ...body, previewLines: [{ text: "x", level: "z" }] }).success).toBe(false);
});
