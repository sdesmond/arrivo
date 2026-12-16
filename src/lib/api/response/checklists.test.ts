// @vitest-environment node
import { expect, it } from "vitest";
import type { checklistItems, itineraryChecklists } from "@/db/schema";
import { dbChecklistItemToType, dbChecklistToType } from "@/lib/db-mappers";
import { checklistItemResponse, checklistResponse } from "./checklists";

const checklistRow = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  version: 2,
  dayId: "123e4567-e89b-42d3-a456-426614174001",
  position: 4,
  title: "Pack",
  createdAt: new Date("2026-08-02T10:00:00.000Z"),
  updatedAt: new Date("2026-08-02T11:00:00.000Z"),
} as unknown as typeof itineraryChecklists.$inferSelect;
const itemRow = {
  id: "123e4567-e89b-42d3-a456-426614174002",
  version: 1,
  checklistId: checklistRow.id,
  content: "Passport",
  isChecked: true,
  createdAt: new Date("2026-08-02T10:00:00.000Z"),
} as unknown as typeof checklistItems.$inferSelect;
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

it("matches mapped checklists and items, full and sparse", () => {
  expect(checklistItemResponse.schema.safeParse(wire(dbChecklistItemToType(itemRow))).success).toBe(true);
  expect(checklistResponse.schema.safeParse(wire(dbChecklistToType(checklistRow, [itemRow]))).success).toBe(true);
  const sparse = dbChecklistToType({ ...checklistRow, title: null, createdAt: null, updatedAt: null } as never, []);
  expect(checklistResponse.schema.safeParse(wire(sparse)).success).toBe(true);
});

it("rejects an unlisted field and a non-boolean flag", () => {
  const item = wire(dbChecklistItemToType(itemRow));
  expect(checklistItemResponse.schema.safeParse({ ...item, extra: 1 }).success).toBe(false);
  expect(checklistItemResponse.schema.safeParse({ ...item, isChecked: "yes" }).success).toBe(false);
  expect(
    checklistResponse.schema.safeParse({ ...wire(dbChecklistToType(checklistRow, [])), tripId: "x" }).success
  ).toBe(false);
});
