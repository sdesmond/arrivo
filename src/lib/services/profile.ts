import "server-only";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ActivityEventType, type Actor, type IdempotentRequest, type UserProfile } from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { getProfile as getContract, updateProfile as updateContract } from "@/lib/api/contract/profile";
import { withIdempotency } from "@/lib/api/idempotency";
import { isUniqueViolation } from "@/lib/error-utils";
import { encryptOptionalField, isFieldEncryptionConfigured } from "@/lib/field-encryption";
import { getUserById } from "@/lib/queries";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { lockUserForUpdate } from "@/lib/server-action-locks";
import { normalizeUsername } from "@/lib/username";
import { ConflictError } from "./conflict-error";
import { TripNotFoundError } from "./trip-access";
import { ValidationFailedError } from "./validation-failed-error";

export const TRAVEL_DOCUMENTS_NEED_KEY = "Saving travel documents needs DATA_ENCRYPTION_KEY set on the server.";
const USERNAME_TAKEN = "That username is taken.";
const DEFAULT_WARNING_THRESHOLD = 80;
const DEFAULT_DANGER_THRESHOLD = 90;

// Passport and Known Traveler Numbers are stored encrypted; clearing them (null/"") needs no key.
export function travelDocumentsNeedKey(patch: { passportNumber?: string | null; knownTravelerNumber?: string | null }) {
  return !!(patch.passportNumber || patch.knownTravelerNumber) && !isFieldEncryptionConfigured();
}

/** Refuses travel document numbers without a key, naming every sent field. Call it after the replay lookup. */
export function assertTravelDocumentsKey(patch: {
  passportNumber?: string | null;
  knownTravelerNumber?: string | null;
}) {
  if (!travelDocumentsNeedKey(patch)) return;
  throw new ValidationFailedError(TRAVEL_DOCUMENTS_NEED_KEY, {
    ...(patch.passportNumber && { passportNumber: [TRAVEL_DOCUMENTS_NEED_KEY] }),
    ...(patch.knownTravelerNumber && { knownTravelerNumber: [TRAVEL_DOCUMENTS_NEED_KEY] }),
  });
}

function toDbPatch(body: ReturnType<typeof updateContract.body.parse>): Record<string, unknown> {
  const { name, username, passportNumber, knownTravelerNumber, ...plain } = body;
  const dbPatch: Record<string, unknown> = { ...plain };
  if (name !== undefined) dbPatch.name = name || null;
  if (username !== undefined) dbPatch.username = normalizeUsername(username);
  if (passportNumber !== undefined) dbPatch.passportNumber = encryptOptionalField(passportNumber);
  if (knownTravelerNumber !== undefined) dbPatch.knownTravelerNumber = encryptOptionalField(knownTravelerNumber);
  return dbPatch;
}

export async function getProfile(actor: Actor, input: unknown = {}): Promise<UserProfile> {
  getContract.body.parse(input);
  const profile = await getUserById(actor.userId);
  if (!profile) throw new TripNotFoundError();
  return profile;
}

/**
 * Applies a partial edit to the actor's own profile. Omitted keys stay as stored. A username change is read and
 * written under the user lock so the old value can be recorded; a taken username is a conflict.
 */
export async function updateProfile(
  actor: Actor,
  input: unknown,
  replay?: IdempotentRequest
): Promise<{ name: string | null; username: string }> {
  const body = updateContract.body.parse(input);

  let renamedFrom: string | undefined;
  let result;
  try {
    result = await db.transaction((transaction) =>
      guardTransactionDeadline(transaction, () =>
        withIdempotency<{ name: string | null; username: string }>(
          transaction,
          { actor, request: replay, payload: body },
          {
            authorize: async () => {
              await lockUserForUpdate(transaction, actor.userId);
            },
            mutate: async () => {
              renamedFrom = undefined;
              // After the replay lookup, so a stored response is answered even if the key was removed since.
              assertTravelDocumentsKey(body);
              const dbPatch = toDbPatch(body);
              const [current] = await transaction
                .select({
                  name: users.name,
                  username: users.username,
                  warningThreshold: users.warningThreshold,
                  dangerThreshold: users.dangerThreshold,
                })
                .from(users)
                .where(eq(users.id, actor.userId));
              if (!current) throw new TripNotFoundError();
              if (body.warningThreshold !== undefined || body.dangerThreshold !== undefined) {
                const warning = body.warningThreshold ?? current.warningThreshold ?? DEFAULT_WARNING_THRESHOLD;
                const danger = body.dangerThreshold ?? current.dangerThreshold ?? DEFAULT_DANGER_THRESHOLD;
                if (warning >= danger) {
                  const message = "Warning threshold must be less than danger threshold.";
                  throw new ValidationFailedError(message, { warningThreshold: [message] });
                }
              }
              if (Object.keys(dbPatch).length === 0) return { name: current.name, username: current.username };
              const [saved] = await transaction
                .update(users)
                .set(dbPatch)
                .where(eq(users.id, actor.userId))
                .returning({ name: users.name, username: users.username });
              if (saved.username !== current.username) renamedFrom = current.username;
              return { name: saved.name, username: saved.username };
            },
          }
        )
      )
    );
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(USERNAME_TAKEN);
    throw error;
  }
  if (!result.replayed) {
    // After commit, with the pre-change username and the stable ID; the new value is deliberately not stored.
    if (renamedFrom !== undefined) {
      recordActivity({
        type: ActivityEventType.UsernameChanged,
        actor: { id: actor.userId, username: renamedFrom },
      });
    }
    revalidatePath("/profile");
    revalidatePath("/trips");
  }
  return result.value;
}
