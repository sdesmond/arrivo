import { eventDistance as contract } from "@/lib/api/contract/routing";
import { ApiError } from "@/lib/api/errors";
import { apiRoute } from "@/lib/api/route";
import { assertRateLimitAvailable, spendRateLimitToken } from "@/lib/rate-limit";
import { getRouteDistanceTime, roundLiveOrigin } from "@/lib/route";
import { requireTripRole } from "@/lib/services/trip-access";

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
    return getRouteDistanceTime(roundLiveOrigin(body.origin), body.destination, body.transitMode, () =>
      spendRateLimitToken("mapboxRouting", actor.userId)
    );
  }
);
