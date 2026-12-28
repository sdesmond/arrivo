import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { db } from "@/db";
import { collaborators, days, trips } from "@/db/schema";
import type { Actor, IdempotentRequest, Trip, TripDetailPayload, TripListEntry } from "@/data/types";
import { LiveSyncEventType, TransitMode } from "@/data/types";
import {
  createTrip as createContract,
  deleteTrip as deleteContract,
  getTrip as readContract,
  listTrips as listContract,
  updateTrip as contract,
} from "@/lib/api/contract/trips";
import { withIdempotency } from "@/lib/api/idempotency";
import { isSupportedCurrencyCode, normalizeCurrencyCode } from "@/lib/currencies";
import { dbTripToType, isTransitMode } from "@/lib/db-mappers";
import { matchesRecordedCreation, recordCreation } from "./creation-records";
import { prefetchTripConversions, recalculateTripExpenses } from "./expense-conversions";
import { createTripInTransaction } from "@/lib/membership-writes";
import { getNow } from "@/lib/mock-date";
import { getTripDetail, listTripsForUser } from "@/lib/queries";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { recordTripCreated } from "@/lib/trip-activity";
import { detectPreferredCurrency } from "@/lib/utils";
import { publishTripEvent, publishUserEvent, purgeTripTopic } from "@/lib/trip-events";
import { buildDatelessDayRow, buildDayRows } from "@/lib/create-trip-days";
import { resolveTripDateRange } from "@/lib/date-sync";
import type { DbTransaction } from "@/lib/row-locks";
import { lockClientIds } from "./client-ids";
import { ConflictError } from "./conflict-error";
import { refuseRecentlyDeleted } from "./deletion-records";
import { recordTripCascade, selectTripCascade } from "./trip-cascade";
import { generateTripCover } from "./trip-cover-generation";
import { discardStoredFile, queueFileDeletions, removeQueuedFiles, type QueuedFileDeletion } from "@/lib/file-cleanup";
import { isOwnTripCoverFile } from "@/lib/url-policy";
import { requireTripRole, TripNotFoundError } from "./trip-access";
import { applyTripDateChange } from "./trip-date-change";
import { lockTrip, runTripWrite } from "./trip-write";
import { ValidationFailedError } from "./validation-failed-error";
import { assertRowVersion } from "./version-mismatch-error";

export async function getTrip(actor: Actor, tripId: string): Promise<TripDetailPayload> {
  tripId = readContract.params.parse({ tripId }).tripId;
  await requireTripRole(tripId, actor.userId, "viewer");
  // One read-only snapshot, so a write committing mid-read can't give the ETag a payload mixing two states.
  // getTripDetail turns access lost since the check above into Next's notFound(); answer it as a plain 404.
  const detail = await db
    .transaction((transaction) => getTripDetail(tripId, actor.userId, transaction), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    })
    .catch((error: unknown) => {
      if (String((error as { digest?: unknown })?.digest).includes("NEXT_HTTP_ERROR_FALLBACK;404")) return null;
      throw error;
    });
  if (!detail) throw new TripNotFoundError();
  return detail;
}

export async function updateTrip(
  actor: Actor,
  tripId: string,
  input: unknown,
  replay?: IdempotentRequest,
  expectedVersion?: number
): Promise<Trip> {
  tripId = contract.params.parse({ tripId }).tripId;
  const body = contract.body.parse(input);
  const {
    convertCurrency,
    resolution,
    confirmation,
    startDate,
    endDate,
    days: expectedDays,
    expectRemoved,
    ...patch
  } = body;
  await requireTripRole(tripId, actor.userId, "editor");
  if ((expectedDays === undefined) !== (expectRemoved === undefined)) {
    throw new ValidationFailedError("Send days and expectRemoved together.", {
      days: ["Required together with expectRemoved."],
    });
  }
  if (resolution && !confirmation && !expectedDays) {
    throw new ValidationFailedError("Send the confirmation from the preview with the resolution.", {
      confirmation: ["Required with a resolution."],
    });
  }
  if (confirmation && !resolution) {
    throw new ValidationFailedError("Send a resolution with the confirmation.", {
      resolution: ["Required with a confirmation."],
    });
  }
  if (convertCurrency && !patch.budgetCurrency) {
    throw new ValidationFailedError("Name the budget currency to convert to.", {
      budgetCurrency: ["Required with convertCurrency."],
    });
  }
  // Rates come from a slow outside service, so they are fetched before the trip lock rather than under it.
  const prefetched = convertCurrency ? await prefetchTripConversions(tripId, patch.budgetCurrency ?? null) : undefined;
  const changesDates = startDate !== undefined || endDate !== undefined;
  let queued: QueuedFileDeletion[] = [];
  const saved = await runTripWrite(
    actor,
    tripId,
    { replay, payload: body, revalidate: ["/trips"] },
    (transaction, markChanged) => ({
      authorize: async () => {
        if (expectedDays)
          await lockClientIds(
            transaction,
            expectedDays.map((day) => `day:${day.id}`)
          );
        await lockTrip(transaction, tripId);
        await requireTripRole(tripId, actor.userId, "editor", transaction);
      },
      mutate: async () => {
        queued = [];
        const [current] = await transaction.select().from(trips).where(eq(trips.id, tripId));
        if (!current) throw new TripNotFoundError();
        assertRowVersion(current.version, expectedVersion, "trip");
        let dateColumns: { startDate: string | null; endDate: string | null } | undefined;
        const range = resolveTripDateRange(
          { startDate: current.startDate ?? undefined, endDate: current.endDate ?? undefined },
          { startDate, endDate }
        );
        const effectiveStart = startDate === null ? null : (range.startDate ?? null);
        const effectiveEnd = effectiveStart === null ? null : (range.endDate ?? null);
        const datesDiffer = effectiveStart !== current.startDate || effectiveEnd !== current.endDate;
        if (!expectedDays && (confirmation || resolution) && (!changesDates || !datesDiffer || startDate === null)) {
          throw new ConflictError(
            "Trip dates changed before this confirmation was applied. Review the date change again."
          );
        }
        if (expectedDays || (changesDates && datesDiffer)) {
          // A preview throws here, before any write, so the transaction rolls back and nothing is cached for replay.
          const change = await applyTripDateChange(
            transaction,
            tripId,
            current,
            {
              startDate,
              endDate,
              resolution,
              confirmation,
              ...(expectedDays ? { days: expectedDays, expectRemoved } : {}),
            },
            actor.userId
          );
          queued = await queueFileDeletions(transaction, change.documentUrls);
          dateColumns = { startDate: change.startDate, endDate: change.endDate };
        }
        if (convertCurrency && patch.budgetCurrency) {
          await recalculateTripExpenses(transaction, tripId, patch.budgetCurrency, prefetched);
        }
        if (Object.keys(patch).length === 0 && !dateColumns) return dbTripToType(current);
        const [updated] = await transaction
          .update(trips)
          .set({ ...patch, ...dateColumns, budgetTotal: patch.budgetTotal?.toString(), updatedAt: new Date() })
          .where(eq(trips.id, tripId))
          .returning();
        if (!updated) throw new TripNotFoundError();
        markChanged();
        return dbTripToType(updated);
      },
    })
  );
  // Best effort after the response: the rows are gone and the names are queued, so a failure (or no request scope to
  // schedule in) only leaves the file for the next drain.
  if (queued.length > 0) {
    try {
      after(() => removeQueuedFiles(queued));
    } catch (error) {
      console.warn("Could not schedule queued file cleanup", error);
    }
  }
  return saved;
}

type CreateTripBody = ReturnType<typeof createContract.body.parse>;

function resolveBudgetCurrency(code?: string): string | undefined {
  const normalizedCode = normalizeCurrencyCode(code);
  if (!normalizedCode) return undefined;
  if (!isSupportedCurrencyCode(normalizedCode)) {
    throw new ValidationFailedError("Invalid budget currency.", { budgetCurrency: ["Invalid budget currency."] });
  }
  return normalizedCode;
}

/**
 * Refuses an inverted or over-long range, and a `dayIds` list that does not name exactly the days the dates produce
 * (one for a dateless trip), up front, so a bad request never reaches the transaction.
 */
function assertDayRange(startDate: string | undefined, endDate: string | undefined, dayIds?: string[]): void {
  if (startDate && endDate && endDate < startDate) {
    const message = "End date must not be before the start date.";
    throw new ValidationFailedError(message, { endDate: [message] });
  }
  let dayCount: number;
  try {
    dayCount = buildDayRows("range-check", startDate, endDate).length || 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid date range.";
    throw new ValidationFailedError(message, { endDate: [message] });
  }
  if (dayIds && dayIds.length !== dayCount) {
    const message = `Send exactly ${dayCount} day ${dayCount === 1 ? "ID" : "IDs"} for these dates.`;
    throw new ValidationFailedError(message, { dayIds: [message] });
  }
}

/**
 * Whether a stored trip is what `body` would have created. Fields the account defaults can fill (currency, transit
 * mode) only count when the request named them, and the cover is ignored: it is generated after the create.
 */
function isSameTrip(row: typeof trips.$inferSelect, body: CreateTripBody, storedDayIds: string[]): boolean {
  const budgetTotal = row.budgetTotal === null ? undefined : Number(row.budgetTotal);
  return (
    row.name === body.name &&
    (row.startDate ?? null) === (body.startDate ?? null) &&
    (row.endDate ?? null) === (body.endDate ?? null) &&
    (row.destinationName ?? null) === (body.destinationName ?? null) &&
    (row.destinationCountry ?? null) === (body.destinationCountry ?? null) &&
    (row.destinationCountryCode ?? null) === (body.destinationCountryCode ?? null) &&
    (row.notes ?? null) === (body.notes ?? null) &&
    budgetTotal === body.budgetTotal &&
    JSON.stringify(row.tags ?? []) === JSON.stringify(body.tags ?? []) &&
    (body.budgetCurrency === undefined || row.budgetCurrency === body.budgetCurrency) &&
    (!body.transitMode || row.transitMode === body.transitMode) &&
    (!body.dayIds || JSON.stringify(body.dayIds) === JSON.stringify(storedDayIds))
  );
}

/** The stored day ids in day order, read only when the request names day ids to compare them with. */
async function readDayIds(transaction: DbTransaction, body: CreateTripBody): Promise<string[]> {
  if (!body.dayIds) return [];
  const rows = await transaction
    .select({ id: days.id, dayNumber: days.dayNumber })
    .from(days)
    .where(eq(days.tripId, body.id));
  return rows.sort((first, second) => first.dayNumber - second.dayNumber).map((row) => row.id);
}

/**
 * Refuses day ids that already exist or were deleted within the retention window. An id held by a trip the caller
 * cannot see answers as not found, so the id's existence is not revealed.
 */
async function refuseTakenDayIds(transaction: DbTransaction, userId: string, dayIds: string[] | undefined) {
  if (!dayIds) return;
  const taken = await transaction
    .select({ id: days.id, tripId: days.tripId })
    .from(days)
    .where(inArray(days.id, dayIds));
  for (const row of taken) await requireTripRole(row.tripId, userId, "viewer", transaction);
  if (taken.length > 0) throw new ConflictError("This ID was already used for a different day.");
  for (const id of dayIds) await refuseRecentlyDeleted(transaction, "day", id);
}

/**
 * Creates the trip with the client's UUID. A repeat of the same id with the same content returns the current row and
 * does no write or cover work; the same id with other content is a conflict, and an id owned by a trip the caller
 * cannot see answers as not found. The cover is generated after the commit and never fails the create.
 */
export async function createTrip(
  actor: Actor,
  input: unknown,
  replay?: IdempotentRequest,
  options: { acceptLanguage?: string } = {}
): Promise<Trip> {
  const body = createContract.body.parse(input);
  assertDayRange(body.startDate, body.endDate, body.dayIds);
  let created: { ownerId: string; ownerUsername: string } | undefined;
  const { value, replayed } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<Trip>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            await lockClientIds(transaction, [`trip:${body.id}`, ...(body.dayIds ?? []).map((id) => `day:${id}`)]);
            const [existing] = await transaction.select({ id: trips.id }).from(trips).where(eq(trips.id, body.id));
            if (existing) await requireTripRole(existing.id, actor.userId, "viewer", transaction);
          },
          mutate: async () => {
            created = undefined;
            const [existing] = await transaction.select().from(trips).where(eq(trips.id, body.id));
            if (existing) {
              // Compare against what the create asked for; the row may have been edited since. Rows made before
              // creation records existed fall back to comparing the live row.
              const recorded = await matchesRecordedCreation(transaction, actor.userId, "trip", body.id, body);
              if (
                recorded === false ||
                (recorded === undefined && !isSameTrip(existing, body, await readDayIds(transaction, body)))
              )
                throw new ConflictError("This ID was already used for a different trip.");
              return dbTripToType(existing);
            }
            await refuseRecentlyDeleted(transaction, "trip", body.id);
            await refuseTakenDayIds(transaction, actor.userId, body.dayIds);
            const result = await createTripInTransaction(transaction, actor.userId, (owner) => {
              // A stored account currency this build no longer supports must not fail a request that never sent one.
              const preferredCurrency = [
                owner.currency ?? undefined,
                detectPreferredCurrency(options.acceptLanguage ?? ""),
              ].find((code) => code !== undefined && isSupportedCurrencyCode(normalizeCurrencyCode(code) ?? ""));
              const resolvedTransitMode = body.transitMode ?? owner.transitMode ?? TransitMode.Drive;
              return {
                tripValues: {
                  id: body.id,
                  name: body.name,
                  startDate: body.startDate ?? null,
                  endDate: body.endDate ?? null,
                  destinationName: body.destinationName ?? null,
                  destinationCountry: body.destinationCountry ?? null,
                  destinationCountryCode: body.destinationCountryCode ?? null,
                  notes: body.notes ?? null,
                  budgetCurrency: resolveBudgetCurrency(body.budgetCurrency ?? preferredCurrency) ?? null,
                  transitMode: isTransitMode(resolvedTransitMode) ? resolvedTransitMode : TransitMode.Drive,
                  budgetTotal: body.budgetTotal?.toString(),
                  tags: body.tags ?? [],
                },
                collaboratorName: owner.name ?? owner.username,
                buildDayRows: (newTripId) => {
                  const dayRows = buildDayRows(newTripId, body.startDate, body.endDate);
                  if (dayRows.length === 0) {
                    const datelessRow = buildDatelessDayRow(newTripId);
                    return body.dayIds ? { ...datelessRow, id: body.dayIds[0] } : datelessRow;
                  }
                  return body.dayIds ? dayRows.map((row, index) => ({ ...row, id: body.dayIds?.[index] })) : dayRows;
                },
              };
            });
            await recordCreation(transaction, actor.userId, "trip", body.id, body);
            const [row] = await transaction.select().from(trips).where(eq(trips.id, result.tripId));
            created = result;
            return dbTripToType(row);
          },
        }
      )
    )
  );
  if (created && !replayed) {
    recordTripCreated({ id: created.ownerId, username: created.ownerUsername }, body.id);
    const cover = await generateTripCover({
      userId: actor.userId,
      tripId: body.id,
      name: body.name,
      destinationName: body.destinationName,
      destinationCenter: body.destinationCenter,
    });
    if (cover) {
      try {
        // Generation runs after the commit and can be slow, so only fill a cover nobody chose in the meantime.
        // The row trigger would count this fill as an edit; it is part of creating the trip, so it keeps version 1.
        // keep_version applies to every write in this transaction, so it must hold only the cover update.
        const applied = await db.transaction(async (transaction) => {
          await transaction.execute(sql`select set_config('arrivo.keep_version', 'on', true)`);
          return transaction
            .update(trips)
            .set(cover)
            .where(and(eq(trips.id, body.id), isNull(trips.coverImageUrl)))
            .returning({ id: trips.id });
        });
        if (applied.length === 0 && isOwnTripCoverFile(cover.coverImageUrl, body.id))
          await discardStoredFile(cover.coverImageUrl);
      } catch (error) {
        console.error("Cover image save failed:", error);
        // A generated map tile is stored before the row update; nothing points at it once the update fails.
        if (isOwnTripCoverFile(cover.coverImageUrl, body.id)) await discardStoredFile(cover.coverImageUrl);
      }
    }
    revalidatePath("/trips");
    publishUserEvent(actor.userId, { type: LiveSyncEventType.MembershipChanged, tripId: body.id });
  }
  return value;
}

export async function listTrips(actor: Actor, input: unknown = {}): Promise<{ trips: TripListEntry[] }> {
  listContract.body.parse(input);
  return { trips: await listTripsForUser(actor.userId, getNow()) };
}

/** Deletes under the trip lock; missing rows are successful retries, while existing rows require a manager. */
export async function deleteTrip(
  actor: Actor,
  tripId: string,
  input: unknown,
  replay?: IdempotentRequest,
  expectedVersion?: number
): Promise<null> {
  tripId = deleteContract.params.parse({ tripId }).tripId;
  const body = deleteContract.body.parse(input);
  let deleted = false;
  let queued: QueuedFileDeletion[] = [];
  let recipientIds: string[] = [];
  const { value, replayed } = await db.transaction((transaction) =>
    guardTransactionDeadline(transaction, () =>
      withIdempotency<null>(
        transaction,
        { actor, request: replay, payload: body },
        {
          authorize: async () => {
            // A retried transaction runs this again, and the trip may be gone by then.
            deleted = false;
            await lockClientIds(transaction, [`trip:${tripId}`]);
            try {
              await lockTrip(transaction, tripId);
            } catch (error) {
              if (error instanceof TripNotFoundError) return;
              throw error;
            }
            await requireTripRole(tripId, actor.userId, "manager", transaction);
            deleted = true;
          },
          mutate: async () => {
            if (!deleted) return null;
            const cascade = await selectTripCascade(transaction, tripId);
            const [tripRow] = await transaction
              .select({ coverImageUrl: trips.coverImageUrl, version: trips.version })
              .from(trips)
              .where(eq(trips.id, tripId));
            if (tripRow) assertRowVersion(tripRow.version, expectedVersion, "trip");
            const coverFiles = isOwnTripCoverFile(tripRow?.coverImageUrl, tripId) ? [tripRow.coverImageUrl] : [];
            const members = await transaction
              .select({ userId: collaborators.userId })
              .from(collaborators)
              .where(eq(collaborators.tripId, tripId));
            recipientIds = members.flatMap(({ userId }) => (userId && userId !== actor.userId ? [userId] : []));
            queued = await queueFileDeletions(transaction, [
              ...cascade.files.flatMap(({ url }) => (url ? [url] : [])),
              ...coverFiles,
            ]);
            await transaction.delete(trips).where(eq(trips.id, tripId));
            await recordTripCascade(transaction, tripId, cascade, actor.userId);
            return null;
          },
        }
      )
    )
  );
  if (deleted && !replayed) {
    const event = { type: LiveSyncEventType.TripDeleted, tripId } as const;
    publishTripEvent(tripId, event);
    for (const userId of recipientIds) publishUserEvent(userId, event);
    purgeTripTopic(tripId);
    revalidatePath("/trips");
    if (queued.length > 0) {
      try {
        after(() => removeQueuedFiles(queued));
      } catch (error) {
        console.warn("Could not schedule queued file cleanup", error);
      }
    }
  }
  return value;
}
