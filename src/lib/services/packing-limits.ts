import { and, count, eq, isNull } from "drizzle-orm";
import { packingItems, packingTemplateItems } from "@/db/schema";
import type { DbTransaction } from "@/lib/row-locks";
import { MAX_PACKING_LIST_ITEMS } from "@/lib/validation-limits";
import { ValidationFailedError } from "./validation-failed-error";

/** Refuses one more item or section in a trip's list (`null` is the default list) once it holds the cap. */
export async function assertTripListHasRoom(
  transaction: DbTransaction,
  tripId: string,
  listId: string | null
): Promise<void> {
  const [row] = await transaction
    .select({ total: count() })
    .from(packingItems)
    .where(
      and(
        eq(packingItems.tripId, tripId),
        listId === null ? isNull(packingItems.listId) : eq(packingItems.listId, listId)
      )
    );
  if ((row?.total ?? 0) >= MAX_PACKING_LIST_ITEMS) {
    throw new ValidationFailedError(`A packing list holds at most ${MAX_PACKING_LIST_ITEMS} items.`, {});
  }
}

/** Refuses one more item or section in a template once it holds the cap. */
export async function assertTemplateHasRoom(transaction: DbTransaction, templateId: string): Promise<void> {
  const [row] = await transaction
    .select({ total: count() })
    .from(packingTemplateItems)
    .where(eq(packingTemplateItems.templateId, templateId));
  if ((row?.total ?? 0) >= MAX_PACKING_LIST_ITEMS) {
    throw new ValidationFailedError(`A template holds at most ${MAX_PACKING_LIST_ITEMS} items.`, {});
  }
}
