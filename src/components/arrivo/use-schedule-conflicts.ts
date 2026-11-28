"use client";

import { useEffect, useState } from "react";
import type { ScheduleConflict, TransitMode, TripEvent } from "@/data/types";
import { api } from "@/lib/api/client";
import { dayScheduleConflicts } from "@/lib/api/contract/routing";

interface ConflictState {
  key: string;
  conflicts: ScheduleConflict[];
}

// The server only compares these. Linked reservation entries have no coordinates, and their non-UUID ids would get the
// whole query rejected.
function isRoutable(event: TripEvent): boolean {
  return event.locationLat != null && event.locationLng != null && event.startAt != null && event.endAt != null;
}

function getConflictsKey(
  events: TripEvent[],
  tripId: string | undefined,
  tripTransitMode: TransitMode | null | undefined,
  walkThresholdMeters: number | null | undefined
): string {
  return [
    tripId ?? "none",
    tripTransitMode ?? "none",
    walkThresholdMeters ?? "none",
    ...events.map(
      (event) =>
        `${event.id}:${event.locationLat}:${event.locationLng}:${event.position}:${event.startAt}:${event.endAt}`
    ),
  ].join("|");
}

export function useScheduleConflicts(
  events: TripEvent[],
  tripId: string | undefined,
  tripTransitMode: TransitMode | null | undefined,
  walkThresholdMeters: number | null | undefined
): ScheduleConflict[] {
  const conflictsKey = getConflictsKey(events, tripId, tripTransitMode, walkThresholdMeters);
  const routableEventCount = events.filter(isRoutable).length;
  const [conflictState, setConflictState] = useState<ConflictState>(() => ({ key: conflictsKey, conflicts: [] }));

  useEffect(() => {
    if (routableEventCount < 2 || !tripId || !tripTransitMode) return;
    let active = true;
    void api(dayScheduleConflicts, {
      params: { tripId },
      body: {
        events: events.filter(isRoutable),
        transitMode: tripTransitMode,
        walkThresholdMeters: walkThresholdMeters ?? null,
      },
    })
      .then((result) => {
        if (active) setConflictState({ key: conflictsKey, conflicts: result });
      })
      .catch(() => {
        if (active) setConflictState({ key: conflictsKey, conflicts: [] });
      });
    return () => {
      active = false;
    };
  }, [events, routableEventCount, conflictsKey, tripId, tripTransitMode, walkThresholdMeters]);

  return conflictState.key === conflictsKey ? conflictState.conflicts : [];
}
