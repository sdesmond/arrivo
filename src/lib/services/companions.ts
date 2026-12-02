import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { db } from "@/db";
import { userCompanions } from "@/db/schema";
import type { Actor, IdempotentRequest } from "@/data/types";
import {
  addCompanion as createContract,
  deleteCompanion as deleteContract,
  updateCompanion as updateContract,
} from "@/lib/api/contract/profile";
import { withIdempotency } from "@/lib/api/idempotency";
import { dbCompanionToType } from "@/lib/db-mappers";
import { encryptOptionalField, isEncryptedField } from "@/lib/field-encryption";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { lockUserForUpdate, type DbTransaction } from "@/lib/server-action-locks";
import { MAX_COMPANIONS } from "@/lib/validation-limits";
import { lockClientIds } from "./client-ids";
import { ConflictError } from "./conflict-error";
import { recordDeletion, refuseRecentlyDeleted } from "./deletion-records";
import { TRAVEL_DOCUMENTS_NEED_KEY, travelDocumentsNeedKey } from "./profile";
import { TripNotFoundError } from "./trip-access";
import { ValidationFailedError } from "./validation-failed-error";

function encryptDocuments(fields: z.output<typeof updateContract.body>) {
  const { passportNumber, knownTravelerNumber, ...plain } = fields;
  return {
    ...plain,
    ...(passportNumber === undefined ? {} : { passportNumber: encryptOptionalField(passportNumber) }),
    ...(knownTravelerNumber === undefined ? {} : { knownTravelerNumber: encryptOptionalField(knownTravelerNumber) }),
  };
}

function checkDocumentKey(fields: z.output<typeof updateContract.body>) {
  if (travelDocumentsNeedKey(fields)) {
    throw new ValidationFailedError(TRAVEL_DOCUMENTS_NEED_KEY, {
      ...(fields.passportNumber && { passportNumber: [TRAVEL_DOCUMENTS_NEED_KEY] }),
      ...(fields.knownTravelerNumber && { knownTravelerNumber: [TRAVEL_DOCUMENTS_NEED_KEY] }),
    });
  }
}

async function findCompanion(transaction: DbTransaction, id: string) {
  const [row] = await transaction.select().from(userCompanions).where(eq(userCompanions.id, id)).for("update");
  return row;
}

function ownedCompanion(actor: Actor, id: string) {
  return and(eq(userCompanions.id, id), eq(userCompanions.userId, actor.userId));
}

export async function addCompanion(actor: Actor, input: unknown, replay?: IdempotentRequest): Promise<{ id: string }> {
  const { id, ...fields } = createContract.body.parse(input);
  const body = {
    name: fields.name,
    age: fields.age ?? null,
    passportNumber: fields.passportNumber ?? null,
    passportExpiry: fields.passportExpiry ?? null,
    passportNationality: fields.passportNationality ?? null,
    knownTravelerNumber: fields.knownTravelerNumber ?? null,
    username: fields.username ?? null,
  };

  let created = false;
  const { value } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () => {
      let existing: Awaited<ReturnType<typeof findCompanion>>;
      function matchesExisting() {
        const encryptedPassport = existing.passportNumber && isEncryptedField(existing.passportNumber);
        const encryptedTravelerNumber = existing.knownTravelerNumber && isEncryptedField(existing.knownTravelerNumber);
        if (
          (encryptedPassport && body.passportNumber === null) ||
          (encryptedTravelerNumber && body.knownTravelerNumber === null)
        )
          return false;
        if (encryptedPassport || encryptedTravelerNumber) checkDocumentKey(body);
        const companion = dbCompanionToType(existing);
        return (
          companion.name.trim() === body.name &&
          (companion.age ?? null) === body.age &&
          (companion.passportNumber?.trim() || null) === body.passportNumber &&
          (companion.passportExpiry ?? null) === body.passportExpiry &&
          (companion.passportNationality?.trim() || null) === body.passportNationality &&
          (companion.knownTravelerNumber?.trim() || null) === body.knownTravelerNumber &&
          (companion.username?.trim() || null) === body.username
        );
      }

      return withIdempotency<{ id: string }>(
        transaction,
        { actor, request: replay, payload: { id, ...body } },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`companion:${id}`]);
            await lockUserForUpdate(transaction, actor.userId);
            existing = await findCompanion(transaction, id);
            if (existing && existing.userId !== actor.userId) throw new TripNotFoundError();
          },
          validateReplay: async (result) => {
            if (!existing || result.id !== id || !matchesExisting()) {
              throw new ConflictError("This companion was changed or removed since the original request.");
            }
          },
          mutate: async () => {
            if (existing) {
              if (!matchesExisting()) throw new ConflictError("This ID was already used for a different companion.");
              return { id };
            }
            await refuseRecentlyDeleted(transaction, "companion", id);
            const [{ count, nextPosition }] = await transaction
              .select({
                count: sql<number>`count(*)::int`,
                nextPosition: sql<number>`coalesce(max(${userCompanions.position}), -1) + 1`,
              })
              .from(userCompanions)
              .where(eq(userCompanions.userId, actor.userId));
            if (count >= MAX_COMPANIONS) {
              throw new ValidationFailedError(`Companion limit reached (${MAX_COMPANIONS} maximum).`);
            }
            checkDocumentKey(body);
            await transaction.insert(userCompanions).values({
              ...encryptDocuments(body),
              name: body.name,
              id,
              userId: actor.userId,
              position: nextPosition,
            });
            created = true;
            return { id };
          },
        }
      );
    })
  );
  if (created) revalidatePath("/profile");
  return value;
}

export async function updateCompanion(
  actor: Actor,
  id: string,
  input: unknown,
  replay?: IdempotentRequest
): Promise<{ id: string }> {
  id = updateContract.params.parse({ id }).id;
  const body = updateContract.body.parse(input);
  let updated = false;
  const { value } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<{ id: string }>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`companion:${id}`]);
            const existing = await findCompanion(transaction, id);
            if (existing?.userId !== actor.userId) throw new TripNotFoundError();
          },
          mutate: async () => {
            checkDocumentKey(body);
            const patch = encryptDocuments(body);
            if (Object.keys(patch).length > 0) {
              await transaction.update(userCompanions).set(patch).where(ownedCompanion(actor, id));
              updated = true;
            }
            return { id };
          },
        }
      )
    )
  );
  if (updated) revalidatePath("/profile");
  return value;
}

export async function deleteCompanion(
  actor: Actor,
  id: string,
  input: unknown = {},
  replay?: IdempotentRequest
): Promise<null> {
  id = deleteContract.params.parse({ id }).id;
  const body = deleteContract.body.parse(input);
  let removed = false;
  await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<null>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`companion:${id}`]);
          },
          mutate: async () => {
            const [row] = await transaction
              .delete(userCompanions)
              .where(ownedCompanion(actor, id))
              .returning({ id: userCompanions.id });
            if (row) {
              await recordDeletion(transaction, "companion", id, actor.userId);
              removed = true;
            }
            return null;
          },
        }
      )
    )
  );
  if (removed) revalidatePath("/profile");
  return null;
}
