import "server-only";
import { db } from "@/db";
import {
  ActivityEventType,
  type ActivityPage,
  type ActivityQuery,
  type ActivityRetentionDays,
  type ActivityRetentionInspection,
  type Actor,
} from "@/data/types";
import { recordActivity } from "@/lib/activity";
import { scheduleActivityMaintenance } from "@/lib/activity-maintenance";
import { decodeActivityCursor, encodeActivityCursor, readActivityPage } from "@/lib/activity-queries";
import { readActivityRetention, saveActivityRetention } from "@/lib/activity-retention";
import { AdminForbiddenError, AdminUnavailableError, ApiError } from "@/lib/api/errors";
import { RequestDeadlineError } from "./request-deadline-error";
import { ValidationFailedError } from "./validation-failed-error";
import { revalidateSafely } from "@/lib/services/revalidate-safely";

function activityUnavailable(): ApiError {
  return new ApiError({ status: 503, code: "activity_unavailable", message: "Activity is unavailable. Try again." });
}

export async function readActivityAsAdmin(actor: Actor, query: ActivityQuery): Promise<ActivityPage> {
  if (query.cursor !== undefined) {
    const cursor = decodeActivityCursor(query.cursor);
    if (!cursor || encodeActivityCursor(cursor.endedAt, cursor.id) !== query.cursor) {
      throw new ValidationFailedError("Invalid activity cursor.", { cursor: ["Invalid activity cursor."] });
    }
  }
  let result;
  try {
    result = await readActivityPage(db, actor.userId, query);
  } catch {
    throw activityUnavailable();
  }
  if (result.status === "forbidden") throw new AdminForbiddenError();
  const { events, actors, loadedAt, nextCursor, invalidRange } = result;
  return {
    events,
    actors,
    loadedAt,
    ...(nextCursor === undefined ? {} : { nextCursor }),
    ...(invalidRange === undefined ? {} : { invalidRange }),
  };
}

export async function readActivityRetentionAsAdmin(actor: Actor): Promise<ActivityRetentionInspection> {
  let result;
  try {
    result = await readActivityRetention(db, actor.userId);
  } catch {
    throw activityUnavailable();
  }
  if (result.status !== "ok") {
    if (result.status === "forbidden") throw new AdminForbiddenError();
    throw activityUnavailable();
  }
  const { days, expired, checkedAt } = result;
  return { days, expired, checkedAt };
}

export async function saveActivityRetentionAsAdmin(
  actor: Actor,
  { days, expectedDays }: { days: ActivityRetentionDays; expectedDays: ActivityRetentionDays }
): Promise<{ days: ActivityRetentionDays }> {
  let result;
  try {
    result = await saveActivityRetention(
      db,
      { id: actor.userId, sessionVersion: actor.sessionVersion },
      days,
      expectedDays
    );
  } catch (error) {
    if (error instanceof RequestDeadlineError) throw error;
    throw activityUnavailable();
  }
  switch (result.status) {
    case "forbidden":
      throw new AdminForbiddenError();
    case "app-unavailable":
      throw new AdminUnavailableError("app-unavailable");
    case "stale":
      throw new ApiError({
        status: 409,
        code: "conflict",
        message: "Activity retention changed since you loaded it. Review saved retention and try again.",
        stale: true,
      });
    case "invalid":
      throw new ValidationFailedError("Invalid activity retention change.");
    case "ok":
      if (result.changed) recordActivity({ type: ActivityEventType.RetentionChanged, actor: result.actor });
      scheduleActivityMaintenance();
      revalidateSafely(["/admin/activity"]);
      return { days: result.days };
  }
}
