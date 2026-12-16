import "server-only";
import { streamRoute } from "@/lib/api/stream-route";
import { requireTripRole } from "@/lib/services/trip-access";
import { createLiveSyncResponse, subscribeTripForUser } from "@/lib/trip-events";

export const GET = streamRoute<{ tripId: string }>(async ({ request, actor, params }) => {
  await requireTripRole(params.tripId, actor.userId, "viewer");

  return createLiveSyncResponse(request.signal, (callback, close) =>
    subscribeTripForUser(params.tripId, actor.userId, callback, close)
  );
});
