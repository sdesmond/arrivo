// @vitest-environment node
import { expect, it } from "vitest";
import type { packingTemplateItems, packingTemplates } from "@/db/schema";
import { dbTemplateItemToType, dbTemplateToType } from "@/lib/db-mappers";
import {
  packingTemplateDetailResponse,
  packingTemplateItemResponse,
  packingTemplateListResponse,
  packingTemplateOrderResponse,
  packingTemplateResponse,
} from "./packing-templates";

const uuid = (suffix: number) => `123e4567-e89b-42d3-a456-4266141740${String(suffix).padStart(2, "0")}`;
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));
const templateRow = {
  id: uuid(1),
  userId: uuid(9),
  name: "Beach",
  createdAt: new Date("2026-08-02T10:00:00.000Z"),
} as unknown as typeof packingTemplates.$inferSelect;
const itemRow = {
  id: uuid(2),
  templateId: uuid(1),
  text: "Towel",
  isLabel: false,
  position: 0,
  labelId: null,
} as unknown as typeof packingTemplateItems.$inferSelect;

it("matches a mapped template, which always carries its creation time", () => {
  expect(packingTemplateResponse.schema.safeParse(wire(dbTemplateToType(templateRow))).success).toBe(true);
  const { createdAt: _createdAt, ...withoutCreatedAt } = wire(dbTemplateToType(templateRow)) as Record<string, unknown>;
  void _createdAt;
  expect(packingTemplateResponse.schema.safeParse(withoutCreatedAt).success).toBe(false);
  expect(
    packingTemplateResponse.schema.safeParse({ ...wire(dbTemplateToType(templateRow)), userId: "x" }).success
  ).toBe(false);
});

it("matches mapped items and sections", () => {
  expect(packingTemplateItemResponse.schema.safeParse(wire(dbTemplateItemToType(itemRow))).success).toBe(true);
  expect(
    packingTemplateItemResponse.schema.safeParse(wire(dbTemplateItemToType({ ...itemRow, labelId: uuid(3) } as never)))
      .success
  ).toBe(true);
  expect(
    packingTemplateItemResponse.schema.safeParse({ ...wire(dbTemplateItemToType(itemRow)), done: true }).success
  ).toBe(false);
});

it("matches the list, empty and filled", () => {
  expect(packingTemplateListResponse.schema.safeParse({ templates: [] }).success).toBe(true);
  expect(
    packingTemplateListResponse.schema.safeParse(wire({ templates: [dbTemplateToType(templateRow)] })).success
  ).toBe(true);
  expect(packingTemplateListResponse.schema.safeParse({ templates: [], extra: 1 }).success).toBe(false);
});

it("matches the detail, with no items and with items", () => {
  const template = wire(dbTemplateToType(templateRow));
  expect(packingTemplateDetailResponse.schema.safeParse({ template, items: [] }).success).toBe(true);
  expect(
    packingTemplateDetailResponse.schema.safeParse({ template, items: [wire(dbTemplateItemToType(itemRow))] }).success
  ).toBe(true);
  expect(packingTemplateDetailResponse.schema.safeParse({ template }).success).toBe(false);
});

it("matches the order with its expected positions", () => {
  const body = {
    items: [{ id: uuid(2), labelId: null }],
    expectedItems: [{ id: uuid(2), position: 0, labelId: uuid(3) }],
  };
  expect(packingTemplateOrderResponse.schema.safeParse(body).success).toBe(true);
  expect(packingTemplateOrderResponse.schema.safeParse({ items: body.items }).success).toBe(false);
  expect(
    packingTemplateOrderResponse.schema.safeParse({ ...body, items: [{ id: uuid(2), labelId: null, position: 1 }] })
      .success
  ).toBe(false);
});
