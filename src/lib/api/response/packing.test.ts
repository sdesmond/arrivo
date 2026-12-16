// @vitest-environment node
import { expect, it } from "vitest";
import type { tripPackingLists } from "@/db/schema";
import { dbPackingItemToType, dbPackingListToType } from "@/lib/db-mappers";
import { packingItemResponse, packingListResponse, packingOrderResponse, pullTemplatesResponse } from "./packing";

const id = "123e4567-e89b-42d3-a456-426614174000";
const parent = "123e4567-e89b-42d3-a456-426614174001";
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

it("matches a mapped packing item, ungrouped and in a list with a section", () => {
  const row = {
    id,
    version: 1,
    name: "Socks",
    done: false,
    tripId: parent,
    listId: null,
    position: 0,
    isLabel: false,
    labelId: null,
  };
  expect(packingItemResponse.schema.safeParse(wire(dbPackingItemToType(row as never))).success).toBe(true);
  const grouped = dbPackingItemToType({ ...row, listId: parent, labelId: parent, done: true } as never);
  expect(packingItemResponse.schema.safeParse(wire(grouped)).success).toBe(true);
  expect(packingItemResponse.schema.safeParse({ ...wire(grouped), extra: 1 }).success).toBe(false);
  expect(packingItemResponse.schema.safeParse({ ...wire(grouped), listId: undefined }).success).toBe(false);
});

it("matches a mapped packing list, full and sparse", () => {
  const row = {
    id,
    version: 1,
    tripId: parent,
    name: "Beach",
    position: 1,
    createdAt: new Date("2026-08-02T10:00:00.000Z"),
  };
  expect(
    packingListResponse.schema.safeParse(
      wire(dbPackingListToType(row as unknown as typeof tripPackingLists.$inferSelect))
    ).success
  ).toBe(true);
  const sparse = dbPackingListToType({ ...row, createdAt: null } as never);
  expect(packingListResponse.schema.safeParse(wire(sparse)).success).toBe(true);
  expect(packingListResponse.schema.safeParse({ ...wire(sparse), items: [] }).success).toBe(false);
});

it("matches the packing order and the pull result", () => {
  expect(packingOrderResponse.schema.safeParse({ listId: null, items: [{ id, labelId: null }] }).success).toBe(true);
  expect(packingOrderResponse.schema.safeParse({ listId: parent, items: [{ id, labelId: parent }] }).success).toBe(
    true
  );
  expect(packingOrderResponse.schema.safeParse({ listId: null, items: [{ id }] }).success).toBe(false);
  expect(pullTemplatesResponse.schema.safeParse({ added: 2, skipped: 0 }).success).toBe(true);
  expect(pullTemplatesResponse.schema.safeParse({ added: -1, skipped: 0 }).success).toBe(false);
});
