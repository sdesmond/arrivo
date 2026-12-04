import { dayScheduleConflicts as contract } from "@/lib/api/contract/routing";
import { ApiError } from "@/lib/api/errors";
import { apiRoute } from "@/lib/api/route";
import { assertRateLimitAvailable, spendRateLimitToken } from "@/lib/rate-limit";
import { getDayScheduleConflicts } from "@/lib/route";
import { assertEventsBelongToTrip, RouteEventMembershipError } from "@/lib/route-request";
import { requireTripRole, TripNotFoundError } from "@/lib/services/trip-access";

export const POST = apiRoute(
  {
    ...contract,
    body: contract.body.catch(() => {
      throw new ApiError({ status: 400, code: "bad_request", message: "Invalid routing request." });
    }),
  },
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
  }
);
