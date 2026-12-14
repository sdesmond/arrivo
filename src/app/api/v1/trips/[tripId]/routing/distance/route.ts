import { eventDistance as contract } from "@/lib/api/contract/routing";
import { apiRoute } from "@/lib/api/route";
import { routeResultResponse } from "@/lib/api/response/places";
import { assertRateLimitAvailable, spendRateLimitToken } from "@/lib/rate-limit";
import { getRouteDistanceTime, roundLiveOrigin } from "@/lib/route";
import { requireTripRole } from "@/lib/services/trip-access";

export const POST = apiRoute(
  contract,
  async ({ actor, params, body }) => {
    await requireTripRole(params.tripId, actor.userId, "viewer");
    assertRateLimitAvailable("mapboxRouting", actor.userId);
    return getRouteDistanceTime(roundLiveOrigin(body.origin), body.destination, body.transitMode, () =>
      spendRateLimitToken("mapboxRouting", actor.userId)
    );
  },
  { response: routeResultResponse }
);
