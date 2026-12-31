import type { TripEvent } from "@/data/types";
import { isEventNow } from "@/lib/utils";

export interface ActiveTripSummarySelectionOptions {
  summaryEvents: TripEvent[];
  todayEvents: TripEvent[];
  now: Date;
  preferManualCurrent?: boolean;
}

export interface ActiveTripSummarySelection {
  currentEvent: TripEvent | null;
  nextEvent: TripEvent | null;
  undatedLinkedEvent: TripEvent | null;
  floatingNow: Date;
}

export function getFloatingNow(now: Date): Date {
  return new Date(
    Date.UTC(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
      now.getMilliseconds()
    )
  );
}

export function getActiveTripSummarySelection({
  summaryEvents,
  todayEvents,
  now,
  preferManualCurrent = false,
}: ActiveTripSummarySelectionOptions): ActiveTripSummarySelection {
  const floatingNow = getFloatingNow(now);
  const currentEvents = summaryEvents.filter((event) => isEventNow(event, now));
  const manualCurrent = preferManualCurrent ? currentEvents.findLast((event) => !event.linkedReservationId) : null;
  const currentEvent = manualCurrent ?? currentEvents.at(-1) ?? null;
  const nextEvent =
    summaryEvents.find((event) => {
      if (!event.startAt) return false;
      return new Date(event.startAt) > floatingNow;
    }) ?? null;
  const undatedLinkedEvent =
    !currentEvent && !nextEvent
      ? (todayEvents.find((event) => !event.startAt && event.linkedReservationId) ?? null)
      : null;

  return {
    currentEvent,
    nextEvent,
    undatedLinkedEvent,
    floatingNow,
  };
}
