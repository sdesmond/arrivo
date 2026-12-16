import { ActivityEventType, type ActivityQuery } from "@/data/types";
import { decodeActivityCursor, encodeActivityCursor } from "@/lib/activity-queries";
import { isUuid } from "@/lib/validation-limits";

export type ActivitySearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  const text = Array.isArray(value) ? value[0] : value;
  return text ? text : undefined;
}

/** An instant the Activity contract accepts, or nothing: a value it would refuse fails the next page or filter change. */
function readInstant(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? undefined : instant.toISOString();
}

/**
 * Reads the Activity page's deep-link parameters into a query the API accepts. Anything it would refuse (an unreadable
 * date, an actor that is not an id, an unknown type, a bad cursor) is dropped, so a stale link opens unfiltered
 * instead of working once and failing on the next page.
 */
export function parseActivityQuery(params: ActivitySearchParams): ActivityQuery {
  const actor = first(params.actor);
  const type = first(params.type);
  const from = readInstant(first(params.from));
  const to = readInstant(first(params.to));
  const cursor = decodeActivityCursor(first(params.cursor));
  return {
    ...(actor && isUuid(actor) ? { actorId: actor } : {}),
    ...(type && (Object.values(ActivityEventType) as string[]).includes(type)
      ? { type: type as ActivityEventType }
      : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(cursor ? { cursor: encodeActivityCursor(cursor.endedAt, cursor.id) } : {}),
  };
}
