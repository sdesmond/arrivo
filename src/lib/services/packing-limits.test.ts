// @vitest-environment node
import { expect, it } from "vitest";
import type { DbTransaction } from "@/lib/row-locks";
import { MAX_PACKING_LIST_ITEMS } from "@/lib/validation-limits";
import { ValidationFailedError } from "./validation-failed-error";
import { assertTemplateHasRoom, assertTripListHasRoom } from "./packing-limits";

function countOf(total: number) {
  return {
    select: () => ({ from: () => ({ where: async () => [{ total }] }) }),
  } as unknown as DbTransaction;
}

it("allows an item while the list is below the cap, up to exactly the cap", async () => {
  await expect(assertTripListHasRoom(countOf(MAX_PACKING_LIST_ITEMS - 1), "trip", null)).resolves.toBeUndefined();
  await expect(assertTripListHasRoom(countOf(0), "trip", "list")).resolves.toBeUndefined();
  await expect(assertTemplateHasRoom(countOf(MAX_PACKING_LIST_ITEMS - 1), "template")).resolves.toBeUndefined();
});

it("refuses an item once the list or template holds the cap", async () => {
  await expect(assertTripListHasRoom(countOf(MAX_PACKING_LIST_ITEMS), "trip", null)).rejects.toBeInstanceOf(
    ValidationFailedError
  );
  await expect(assertTripListHasRoom(countOf(MAX_PACKING_LIST_ITEMS), "trip", "list")).rejects.toMatchObject({
    message: "A packing list holds at most 1000 items.",
  });
  await expect(assertTemplateHasRoom(countOf(MAX_PACKING_LIST_ITEMS + 5), "template")).rejects.toMatchObject({
    message: "A template holds at most 1000 items.",
  });
});
