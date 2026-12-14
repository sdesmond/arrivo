import { dayScheduleConflicts as contract } from "@/lib/api/contract/routing";
import { apiRoute } from "@/lib/api/route";
import { scheduleConflictsResponse } from "@/lib/api/response/places";
import { assertRateLimitAvailable, spendRateLimitToken } from "@/lib/rate-limit";
import { getDayScheduleConflicts } from "@/lib/route";
import { assertEventsBelongToTrip, RouteEventMembershipError } from "@/lib/route-request";
import { requireTripRole, TripNotFoundError } from "@/lib/services/trip-access";

export const POST = apiRoute(
  contract,
  async ({ actor, params, body }) => {
    await requireTripRole(params.tripId, actor.userId, "viewer");
    assertRateLimitAvailable("mapboxRouting", actor.userId);
    try {
      await assertEventsBelongToTrip(params.tripId, body.events);
    } catch (error) {
      if (error instanceof RouteEventMembershipError) throw new TripNotFoundError();
      throw error;
    }
    return getDayScheduleConflicts(body.events, params.tripId, body.transitMode, body.walkThresholdMeters, () =>
      spendRateLimitToken("mapboxRouting", actor.userId)
    );
  },
  { response: scheduleConflictsResponse }
);
