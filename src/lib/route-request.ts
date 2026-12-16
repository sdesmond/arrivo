import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { events as eventsTable } from "@/db/schema";
import type { TripEvent } from "@/data/types";

export class RouteEventMembershipError extends Error {
  constructor() {
    super("Event(s) do not belong to trip");
    this.name = "RouteEventMembershipError";
  }
}

export async function assertEventsBelongToTrip(tripId: string, events: TripEvent[]): Promise<void> {
  if (events.length === 0) {
    return;
  }

  const eventIds = events.map((event) => event.id);
  const ownedEvents = await db
    .select({ id: eventsTable.id })
    .from(eventsTable)
    .where(and(eq(eventsTable.tripId, tripId), inArray(eventsTable.id, eventIds)));
  const ownedEventIds = new Set(ownedEvents.map((event) => event.id));

  if (eventIds.some((eventId) => !ownedEventIds.has(eventId))) {
    throw new RouteEventMembershipError();
  }
}
